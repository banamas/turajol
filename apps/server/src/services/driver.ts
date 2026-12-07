/**
 * Действия водителя — из приложения, SMS-команд и (с исполнителем 'sim') демо-симулятора.
 * Все методы имеют вид (visitId, вход, actor): водитель может трогать только свои визиты.
 *
 * Обещания водителю (docs/research/drivers-ux.md): опоздание никогда не отменяет запись,
 * честное предупреждение сохраняет приоритет, поломка не сжигает место, отмена заранее — без штрафа.
 */
import type { AiDecisionDTO, DriverDTO, DriverNotificationDTO, Lang, VehicleDTO, VehicleType, VisitDTO, WaybillDTO } from '@tz/shared';
import { HOUR, MINUTE, isFinalStatus, isPreGateStatus } from '@tz/shared';
import { AppError, conflict, notFound } from '../core/errors';
import { toDriverDTO, toVehicleDTO, toWaybillDTO } from '../db/mappers';
import { driversRepo, suppliersRepo, vehiclesRepo, visitsRepo, waybillsRepo } from '../db/repos';
import { VEHICLE_SPECS } from '../db/seed/fleet';
import type { VisitRow } from '../db/types';
import { alertKey, type AlertService } from './alerts';
import { requirePlate, type BookInput, type BookingService } from './booking';
import type { Actor, ServiceContext } from './context';
import type { NotificationService } from './notifications';
import type { PlannerService } from './planner';
import type { PingInput, TrackingService } from './tracking';
import type { VisitStore } from './visit-store';
import type { WeighingService } from './weighing';

/** «Не знаю, на сколько опоздаю» — планируем с запасом в час; водитель всегда может выбрать окно сам. */
const UNKNOWN_DELAY_MIN = 60;
/** Отмена не позже чем за столько до окна — не неявка (честность поощряется). */
const EARLY_CANCEL_MS = 2 * HOUR;
/** Сколько закрытый рейс остаётся главным экраном водителя (виртуальное время). */
const FINISHED_VISIBLE_MS = 3 * HOUR;
/** Типичные тара и грузоподъёмность, если водитель указал тип, которого нет в справочнике парка. */
const GENERIC_VEHICLE = { tareKg: 15000, maxPayloadKg: 25000, maxGrossKg: 40000 };
/**
 * Нажатие, сделанное без сети, телефон отправляет позже с отметкой clientAt. Верим ей, если она
 * не из будущего и не старше этого срока (дольше без сети телефон не копит действия).
 */
const OFFLINE_ACTION_MAX_AGE_MS = 6 * HOUR;
/** Машина «занята» прежним водителем, если он ездил на ней недавно — перехватить её нельзя. */
const VEHICLE_RECENT_USE_MS = 6 * HOUR;

/** Причина события visit.changed, когда водитель ответил на вызов «Еду на КПП». */
export const CALL_ACK_CAUSE = 'call_ack';

export type StopCheckAnswer = 'driving' | 'breakdown' | 'resting';

export class DriverService {
  constructor(
    private readonly ctx: ServiceContext,
    private readonly visits: VisitStore,
    private readonly booking: BookingService,
    private readonly tracking: TrackingService,
    private readonly planner: PlannerService,
    private readonly weighing: WeighingService,
    private readonly alerts: AlertService,
    private readonly notifications: NotificationService,
  ) {}

  // ───────────────────────────── Профиль, машины, накладные ─────────────────────────────

  updateProfile(driverId: string, patch: { name?: string; lang?: Lang }): DriverDTO {
    const name = patch.name?.trim();
    const row = this.ctx.uow.run(() =>
      driversRepo.update(this.ctx.db, driverId, { ...(name ? { name } : {}), ...(patch.lang ? { lang: patch.lang } : {}) }),
    );
    return toDriverDTO(row);
  }

  vehicles(driverId: string): VehicleDTO[] {
    return vehiclesRepo.listByDriver(this.ctx.db, driverId).map(toVehicleDTO);
  }

  /**
   * Номер вводится один раз; если машина сменила водителя — закрепляется за новым. Но не пока прежний
   * водитель на ней ездит (активный или недавний рейс): тогда переназначает диспетчер.
   */
  addVehicle(driverId: string, input: { plate: string; type: VehicleType }): VehicleDTO {
    const plate = requirePlate(input.plate);
    const spec = input.type === 'grain_truck' ? null : VEHICLE_SPECS[input.type];
    const typical = spec
      ? { tareKg: mid(spec.tareKg), maxPayloadKg: mid(spec.payloadKg), maxGrossKg: GENERIC_VEHICLE.maxGrossKg }
      : GENERIC_VEHICLE;
    const row = this.ctx.uow.run(() => {
      const existing = vehiclesRepo.get(this.ctx.db, plate);
      if (existing) {
        const owner = existing.driverId;
        if (owner !== null && owner !== driverId) this.assertVehicleFree(plate, owner, driverId);
        return vehiclesRepo.update(this.ctx.db, plate, { driverId, type: input.type });
      }
      return vehiclesRepo.insert(this.ctx.db, {
        plate,
        type: input.type,
        ...typical,
        driverId,
        createdAt: this.ctx.clock.now(),
      });
    });
    return toVehicleDTO(row);
  }

  /** Открытые накладные на машину (э-ТТН/СНТ) — водитель выбирает свою при записи. Только на свою машину. */
  waybills(driverId: string, plateInput: string): WaybillDTO[] {
    const plate = requirePlate(plateInput);
    const vehicle = vehiclesRepo.get(this.ctx.db, plate);
    if (!vehicle) return [];
    if (vehicle.driverId !== driverId) throw new AppError('forbidden', 'Vehicle belongs to another driver');
    const open = waybillsRepo.findOpenByPlate(this.ctx.db, plate);
    if (!open || open.visitId !== null) return [];
    const supplier = suppliersRepo.getById(this.ctx.db, open.supplierId);
    return [toWaybillDTO(open, supplier?.name ?? '')];
  }

  // ───────────────────────────── Рейсы ─────────────────────────────

  book(driverId: string, input: BookInput, actor: Actor): VisitDTO {
    return this.visits.dto(this.booking.book(driverId, input, actor, 'app').id);
  }

  /**
   * Текущий рейс (на заводе, иначе ближайший по окну) и остальные будущие записи.
   * Нет живого рейса — только что закрытый остаётся на экране: «Рейс завершён» и чек взвешивания.
   */
  current(driverId: string): { visit: VisitDTO | null; upcoming: VisitDTO[] } {
    const recent = visitsRepo.listByDriver(this.ctx.db, driverId, { limit: 20 });
    const active = recent
      .filter((v) => !isFinalStatus(v.status))
      .sort(
        (a, b) =>
          Number(isPreGateStatus(a.status)) - Number(isPreGateStatus(b.status)) ||
          (a.slotStart ?? a.createdAt) - (b.slotStart ?? b.createdAt),
      );
    const now = this.ctx.clock.now();
    const justFinished = recent
      .filter((v) => isFinalStatus(v.status) && now - v.updatedAt <= FINISHED_VISIBLE_MS)
      .sort((a, b) => b.updatedAt - a.updatedAt)[0];
    const [first, ...rest] = this.visits.dtos(active);
    const visit = first ?? (justFinished ? this.visits.dto(justFinished.id) : null);
    return { visit, upcoming: rest };
  }

  history(driverId: string): VisitDTO[] {
    return this.visits.dtos(visitsRepo.listByDriver(this.ctx.db, driverId, { limit: 50 }));
  }

  /** «Выехал». clientAt — когда нажато на телефоне (нажатие могло ждать сети). */
  depart(visitId: string, actor: Actor, clientAt?: number): VisitDTO {
    const visit = this.own(visitId, actor);
    if (visit.status !== 'booked' && visit.status !== 'en_route') {
      throw new AppError('invalid_transition', 'Visit is not waiting for departure', { status: visit.status });
    }
    this.tracking.depart(visitId, actor, this.actionTime(clientAt));
    return this.visits.dto(visitId);
  }

  location(visitId: string, input: PingInput, actor: Actor) {
    this.own(visitId, actor);
    const result = this.tracking.ping(visitId, input, actor);
    if (result.lateConfirmed) this.planner.requestReplan();
    return { eta: result.eta };
  }

  /**
   * «Опаздываю на N минут». Предупредил за час и раньше — правило F2: приоритет в новом окне.
   * ИИ сразу пересчитывает план; ответ содержит решение (новое окно) или null — окно остаётся.
   * clientAt — когда нажато на телефоне: «заранее» считается от него, а не от прихода сети.
   */
  delay(
    visitId: string,
    minutes: number | null,
    actor: Actor,
    clientAt?: number,
  ): { visit: VisitDTO; decision: AiDecisionDTO | null } {
    const visit = this.own(visitId, actor);
    if (visit.status !== 'booked' && visit.status !== 'en_route') {
      throw new AppError('invalid_transition', 'Delay can be reported only on the way', { status: visit.status });
    }
    const reportedAt = this.actionTime(clientAt);
    const delayMin = minutes ?? UNKNOWN_DELAY_MIN;
    const early =
      visit.earlyReport ||
      (visit.slotStart !== null && visit.slotStart - reportedAt >= this.ctx.params.fairness.earlyReportMin * MINUTE);
    this.ctx.uow.run(() => {
      this.visits.update(
        visitId,
        {
          delayReportedMin: delayMin,
          earlyReport: early,
          priorityReasons: early && !visit.priorityReasons.includes('early_report')
            ? [...visit.priorityReasons, 'early_report']
            : visit.priorityReasons,
        },
        {
          actor,
          cause: 'delay',
          data: { minutes: delayMin, unknown: minutes === null, earlyReport: early, reportedAt },
        },
        'delay_reported',
      );
      // Опоздание считается от окна на момент сообщения (как в планировщике), без окна — от сообщения.
      const arrivalAt = (visit.slotStart ?? reportedAt) + delayMin * MINUTE;
      this.tracking.reportArrival(visitId, arrivalAt, actor);
    });
    const decision = this.planner.replanFor(visitId);
    // Окно осталось (успевает в льготу) или перенос ждёт утверждения диспетчера — подтверждаем приём.
    const pending = decision?.status === 'suggested';
    if (decision === null || pending) {
      const fresh = this.visits.get(visitId);
      this.notifications.notify(fresh.driverId, visitId, 'delay_ack', {
        minutes: delayMin,
        slotStart: fresh.slotStart,
        slotKept: decision === null,
        pending,
      });
    }
    return { visit: this.visits.dto(visitId), decision };
  }

  /** «Поломка»: окно освобождается для коллег, приоритет водителя сохраняется на сутки. */
  breakdown(visitId: string, actor: Actor): VisitDTO {
    const visit = this.own(visitId, actor);
    if (visit.status !== 'booked' && visit.status !== 'en_route') {
      throw new AppError('invalid_transition', 'Breakdown can be reported only on the way', { status: visit.status });
    }
    if (visit.breakdownAt !== null) return this.visits.dto(visitId);
    const now = this.ctx.clock.now();
    this.ctx.uow.run(() => {
      this.visits.update(
        visitId,
        { breakdownAt: now, priorityReasons: withBreakdown(visit) },
        { actor, cause: 'breakdown' },
        'breakdown',
      );
      this.alerts.raise({
        type: 'breakdown',
        severity: 'warning',
        visitId,
        plate: visit.plate,
        materialId: visit.materialId,
        supplierId: visit.supplierId,
        params: { lat: visit.etaLat, lon: visit.etaLon, slotStart: visit.slotStart },
      });
      this.notifications.notify(visit.driverId, visitId, 'breakdown_ack', {
        priorityUntil: now + this.ctx.params.fairness.breakdownPriorityMs,
      });
    });
    this.planner.replanFor(visitId);
    return this.visits.dto(visitId);
  }

  /** Поломку устранил — ИИ подбирает новое окно с приоритетом. */
  resume(visitId: string, actor: Actor): { visit: VisitDTO; decision: AiDecisionDTO | null } {
    const visit = this.own(visitId, actor);
    if (visit.breakdownAt === null) throw conflict('No breakdown to resume from');
    this.ctx.uow.run(() => {
      // 'breakdown' остаётся в причинах приоритета — по нему планировщик даёт место из резерва.
      this.visits.update(visitId, { breakdownAt: null, delayReportedMin: null }, { actor, cause: 'resume' }, 'breakdown_resolved');
      this.tracking.reportArrival(visitId, null, actor);
      this.alerts.resolveByKey(alertKey('breakdown', visitId));
    });
    const decision = this.planner.replanFor(visitId);
    return { visit: this.visits.dto(visitId), decision };
  }

  /**
   * «Еду на КПП» (свайп в приложении или SMS «1»). Это событие визита, а не только запись журнала:
   * его слышат подписчики visit.changed — в демо площадка завода по нему трогает живую машину со стоянки.
   */
  ackCall(visitId: string, actor: Actor): VisitDTO {
    const visit = this.own(visitId, actor);
    if (visit.status !== 'called') throw conflict('The truck has not been called', { status: visit.status });
    this.visits.update(visitId, {}, { actor, cause: CALL_ACK_CAUSE }, 'call_ack');
    return this.visits.dto(visitId);
  }

  /** «Еду» по запросу за 2 ч — место сохранено. */
  confirm(visitId: string, actor: Actor): VisitDTO {
    const visit = this.own(visitId, actor);
    if (!isPreGateStatus(visit.status)) throw conflict('Nothing to confirm', { status: visit.status });
    this.visits.update(visitId, { confirmedAt: this.ctx.clock.now() }, { actor, cause: 'confirm' }, 'confirmed');
    return this.visits.dto(visitId);
  }

  offerRespond(visitId: string, decisionId: string, accept: boolean, actor: Actor) {
    this.own(visitId, actor);
    return this.planner.respondOffer(visitId, decisionId, accept, actor);
  }

  stopCheck(visitId: string, answer: StopCheckAnswer, actor: Actor): VisitDTO {
    const visit = this.own(visitId, actor);
    if (answer === 'breakdown') return this.breakdown(visitId, actor);
    this.visits.note(visitId, 'stop_check_answer', { actor, cause: 'stop_check', data: { answer } });
    if (visit.stopCheckAt !== null && visit.etaState?.stationarySince != null) {
      this.alerts.resolveByKey(alertKey('stopped_vehicle', `${visitId}:${visit.etaState.stationarySince}`));
    }
    return this.visits.dto(visitId);
  }

  disputeWeight(visitId: string, comment: string | null, actor: Actor): VisitDTO {
    this.own(visitId, actor);
    this.weighing.requestControlWeighing(visitId, comment, actor);
    return this.visits.dto(visitId);
  }

  reschedule(visitId: string, slotStart: number, actor: Actor): VisitDTO {
    this.own(visitId, actor);
    this.booking.reschedule(visitId, slotStart, actor);
    return this.visits.dto(visitId);
  }

  /** Отмена заранее (≥ 2 ч) — «спасибо, вы освободили время для коллеги»; позже — мягкий учёт как неявки. */
  cancel(visitId: string, reason: string | null, actor: Actor): VisitDTO {
    const visit = this.own(visitId, actor);
    if (!isPreGateStatus(visit.status)) {
      throw new AppError('invalid_transition', 'Only a visit before the gate can be cancelled', { status: visit.status });
    }
    const now = this.ctx.clock.now();
    const early = visit.slotStart === null || visit.slotStart - now >= EARLY_CANCEL_MS;
    this.ctx.uow.run(() => {
      this.visits.transition(
        visitId,
        'cancelled',
        { cancelledAt: now, cancelReason: reason },
        { actor, cause: 'cancel', data: { early, reason } },
      );
      if (visit.waybillId) waybillsRepo.update(this.ctx.db, visit.waybillId, { visitId: null, status: 'issued' });
      if (!early) {
        const driver = driversRepo.getById(this.ctx.db, visit.driverId);
        if (driver) driversRepo.update(this.ctx.db, driver.id, { noShows30d: driver.noShows30d + 1, streak: 0 });
      }
      this.notifications.notify(visit.driverId, visitId, 'cancelled', { early, byDriver: true });
    });
    return this.visits.dto(visitId);
  }

  notificationsOf(driverId: string): DriverNotificationDTO[] {
    return this.notifications.list(driverId);
  }

  readNotifications(driverId: string, ids: readonly string[]): void {
    this.notifications.markRead(driverId, ids);
  }

  /** Момент действия водителя: отметка телефона, если правдоподобна, иначе — сейчас. */
  private actionTime(clientAt: number | undefined): number {
    const now = this.ctx.clock.now();
    if (clientAt === undefined || clientAt > now || now - clientAt > OFFLINE_ACTION_MAX_AGE_MS) return now;
    return clientAt;
  }

  /** Перехватить машину нельзя, пока на ней ездят: активный рейс или недавний рейс владельца. */
  private assertVehicleFree(plate: string, ownerId: string, claimantId: string): void {
    const now = this.ctx.clock.now();
    const active = visitsRepo.findActiveByPlate(this.ctx.db, plate);
    const lastTrip = visitsRepo.listByDriver(this.ctx.db, ownerId, { limit: 10 }).find((v) => v.plate === plate);
    const recent = lastTrip !== undefined && now - lastTrip.updatedAt < VEHICLE_RECENT_USE_MS;
    if ((active !== null && active.driverId !== claimantId) || recent) {
      throw conflict('Vehicle is registered to another driver: ask the dispatcher to reassign it', { plate });
    }
  }

  /** Визит водителя; чужой визит для водителя «не существует» (не раскрываем чужие рейсы). */
  own(visitId: string, actor: Actor): VisitRow {
    const visit = this.visits.find(visitId);
    if (!visit || (actor.kind === 'driver' && visit.driverId !== actor.driverId)) throw notFound('visit', visitId);
    return visit;
  }
}

function withBreakdown(visit: VisitRow): VisitRow['priorityReasons'] {
  return visit.priorityReasons.includes('breakdown') ? visit.priorityReasons : [...visit.priorityReasons, 'breakdown'];
}

function mid(range: readonly [number, number]): number {
  return Math.round((range[0] + range[1]) / 2 / 100) * 100;
}
