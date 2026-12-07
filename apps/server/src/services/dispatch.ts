/**
 * Действия диспетчера и операторов над визитами: список и карточка рейса, запись по звонку
 * и машина без записи, перенос, вызов, задержание и выпуск, отмена, «разгрузка завершена», выезд.
 * Каждое действие — в журнале визита с исполнителем.
 */
import type { AiDecisionDTO, PlateReadDTO, QueueMove, VisitDTO, VisitEventDTO, VisitStatus } from '@tz/shared';
import { ACTIVE_STATUSES, DAY, VISIT_STATUSES, normalizePhone, parseLocalDate, startOfLocalDay } from '@tz/shared';
import { AppError } from '../core/errors';
import { newId } from '../core/ids';
import { toPlateReadDTO, toVisitEventDTO } from '../db/mappers';
import { driversRepo, materialsRepo, vehiclesRepo, visitEventsRepo, visitsRepo, waybillsRepo } from '../db/repos';
import { VEHICLE_SPECS } from '../db/seed/fleet';
import { GATE_ID } from '../db/seed/world';
import type { VisitRow } from '../db/types';
import { requirePlate, type BookingService } from './booking';
import type { CompletionService } from './completion';
import type { Actor, ServiceContext } from './context';
import type { DecisionLog } from './decisions';
import type { GateService } from './gate';
import { applyQueueMove } from './manual-queue';
import type { NotificationService } from './notifications';
import type { PlannerService } from './planner';
import { plateReadsForVisit } from './queries';
import type { SettingsService } from './settings';
import type { VisitStore } from './visit-store';
import type { WeighingService } from './weighing';

export interface CreateVisitInput {
  plate: string;
  phone: string;
  driverName: string;
  materialId: string;
  supplierId: string | null;
  waybillId: string | null;
  slotStart: number | null;
  channel: 'call' | 'dispatcher' | 'walk_in';
}

export interface VisitDetail {
  visit: VisitDTO;
  events: VisitEventDTO[];
  plateReads: PlateReadDTO[];
  decisions: AiDecisionDTO[];
}

/** Тип машины по умолчанию для материала, если диспетчер записывает незнакомую машину. */
const DEFAULT_VEHICLE: Readonly<Record<string, keyof typeof VEHICLE_SPECS>> = {
  cement_bulk: 'cement_tanker',
  cement_bag: 'flatbed',
  clay: 'dump_truck',
};

const HOLDABLE: readonly VisitStatus[] = ['at_gate', 'weigh_in', 'processing', 'weigh_out'];

export class DispatchService {
  constructor(
    private readonly ctx: ServiceContext,
    private readonly settings: SettingsService,
    private readonly visits: VisitStore,
    private readonly booking: BookingService,
    private readonly gate: GateService,
    private readonly weighing: WeighingService,
    private readonly completion: CompletionService,
    private readonly planner: PlannerService,
    private readonly decisions: DecisionLog,
    private readonly notifications: NotificationService,
  ) {}

  /** Визиты дня (по умолчанию — сегодня); status — код, список через запятую или 'active'. */
  list(query: { date?: string; status?: string }): VisitDTO[] {
    const offset = this.settings.get().utcOffsetMin;
    const from = query.date ? parseLocalDate(query.date, offset) : startOfLocalDay(this.ctx.clock.now(), offset);
    const statuses = parseStatuses(query.status);
    const rows = visitsRepo
      .listByRange(this.ctx.db, from, from + DAY)
      .filter((v) => statuses === null || statuses.includes(v.status));
    return this.visits.dtos(rows);
  }

  detail(id: string): VisitDetail {
    const visit = this.visits.dto(id);
    return {
      visit,
      events: visitEventsRepo.listByVisit(this.ctx.db, id).map(toVisitEventDTO),
      plateReads: plateReadsForVisit(this.ctx.db, id).map(toPlateReadDTO),
      decisions: this.decisions.list({ visitId: id }),
    };
  }

  /** Запись по звонку / вручную или машина без записи прямо на КПП. */
  create(input: CreateVisitInput, actor: Actor): VisitDTO {
    const phone = normalizePhone(input.phone);
    if (!phone) throw new AppError('invalid_phone', 'Not a phone number');
    const plate = requirePlate(input.plate);
    const material = materialsRepo.getById(this.ctx.db, input.materialId);
    if (!material) throw new AppError('validation', `Unknown material ${input.materialId}`);
    const visit = this.ctx.uow.run(() => {
      const driverId = this.ensureDriver(phone, input.driverName.trim());
      this.ensureVehicle(plate, driverId, material.id);
      if (input.channel === 'walk_in') {
        return this.gate.admitWalkIn(
          {
            gateId: GATE_ID,
            plate,
            driverId,
            materialId: material.id,
            supplierId: input.supplierId,
            waybillId: input.waybillId,
            readId: null,
          },
          actor,
        );
      }
      if (input.slotStart === null) throw new AppError('validation', 'A window is required for a booking');
      return this.booking.book(
        driverId,
        {
          plate,
          materialId: material.id,
          supplierId: input.supplierId,
          waybillId: input.waybillId,
          slotStart: input.slotStart,
        },
        actor,
        input.channel,
      );
    });
    return this.visits.dto(visit.id);
  }

  move(id: string, slotStart: number, actor: Actor): VisitDTO {
    this.booking.move(id, slotStart, actor);
    return this.visits.dto(id);
  }

  call(id: string, actor: Actor): VisitDTO {
    this.planner.call(id, actor);
    return this.visits.dto(id);
  }

  /** Отозвать вызов: машина возвращается на стоянку, ИИ вызывает следующую. */
  recall(id: string, actor: Actor): VisitDTO {
    this.planner.recall(id, actor);
    this.planner.requestReplan();
    return this.visits.dto(id);
  }

  /**
   * Ручная перестановка в очереди на въезд. Закреплённые диспетчером машины идут верхним блоком,
   * ИИ вызывает их первыми и в этом порядке; «auto» возвращает машину в общий порядок.
   */
  queueMove(id: string, move: QueueMove, actor: Actor): VisitDTO {
    const visit = this.visits.get(id);
    if (visit.status !== 'arrived') {
      throw new AppError('invalid_transition', 'Only a truck waiting at the parking can be moved in the queue', { status: visit.status });
    }
    const { order, pinned } = this.visits.parkingQueue();
    const next = applyQueueMove(order, pinned, id, move);
    if (next === null) return this.visits.dto(id);
    this.ctx.uow.run(() => {
      this.visits.manual.set(next);
      const position = move === 'auto' ? null : next.indexOf(id) + 1;
      this.visits.note(id, 'queue_move', { actor, cause: 'queue', data: { move, position } });
      this.visits.publishQueue();
    });
    this.planner.requestReplan();
    return this.visits.dto(id);
  }

  /** Снять весь ручной порядок: очередь снова целиком ведёт ИИ. */
  queueReset(actor: Actor): { unpinned: number } {
    const { pinned } = this.visits.parkingQueue();
    this.ctx.uow.run(() => {
      this.visits.manual.set([]);
      for (const id of pinned) this.visits.note(id, 'queue_move', { actor, cause: 'queue', data: { move: 'auto', position: null } });
      this.visits.publishQueue();
    });
    this.planner.requestReplan();
    return { unpinned: pinned.size };
  }

  hold(id: string, reason: string, actor: Actor): VisitDTO {
    const visit = this.visits.get(id);
    if (!HOLDABLE.includes(visit.status)) {
      throw new AppError('invalid_transition', 'Only a truck on site can be held', { status: visit.status });
    }
    this.ctx.uow.run(() => {
      this.visits.transition(id, 'hold', { holdReason: reason }, { actor, cause: 'hold', data: { reason } });
      this.notifications.notify(visit.driverId, id, 'hold', { reason });
    });
    return this.visits.dto(id);
  }

  /** Выпустить с проверки: вернуть на шаг, где задержали, или завершить рейс, если оба взвешивания есть. */
  release(id: string, actor: Actor): VisitDTO {
    const visit = this.visits.get(id);
    if (visit.status !== 'hold') throw new AppError('invalid_transition', 'Visit is not on hold', { status: visit.status });
    this.ctx.uow.run(() => {
      const change = { actor, cause: 'release', data: { holdReason: visit.holdReason } };
      if (visit.weigh2At !== null) {
        this.visits.update(id, { holdReason: null }, change, 'released');
        this.completion.complete(id, actor, 'release');
        return;
      }
      this.visits.transition(id, resumeStatus(visit), { holdReason: null }, change);
    });
    return this.visits.dto(id);
  }

  cancel(id: string, reason: string | null, actor: Actor): VisitDTO {
    const visit = this.visits.get(id);
    this.ctx.uow.run(() => {
      this.visits.transition(
        id,
        'cancelled',
        { cancelledAt: this.ctx.clock.now(), cancelReason: reason, weighbridgeId: null },
        { actor, cause: 'cancel', data: { reason } },
      );
      if (visit.waybillId) waybillsRepo.update(this.ctx.db, visit.waybillId, { visitId: null, status: 'issued' });
      this.notifications.notify(visit.driverId, id, 'cancelled', { early: false, byDriver: false });
    });
    return this.visits.dto(id);
  }

  processingDone(id: string, actor: Actor): VisitDTO {
    this.weighing.readyForSecondWeighing(id, actor);
    return this.visits.dto(id);
  }

  /** Выезд с территории (оператор, будущая камера выезда, симулятор). */
  completeExit(id: string, actor: Actor): VisitDTO {
    this.completion.complete(id, actor, 'exit');
    return this.visits.dto(id);
  }

  private ensureDriver(phone: string, name: string): string {
    const existing = driversRepo.getByPhone(this.ctx.db, phone);
    if (existing) return existing.id;
    return driversRepo.insert(this.ctx.db, {
      id: newId('drv'),
      phone,
      name,
      lang: 'ru',
      simulated: false,
      createdAt: this.ctx.clock.now(),
    }).id;
  }

  private ensureVehicle(plate: string, driverId: string, materialId: string): void {
    const existing = vehiclesRepo.get(this.ctx.db, plate);
    if (existing) {
      if (existing.driverId !== driverId) vehiclesRepo.update(this.ctx.db, plate, { driverId });
      return;
    }
    const type = DEFAULT_VEHICLE[materialId] ?? 'tipper_trailer';
    const spec = VEHICLE_SPECS[type];
    vehiclesRepo.insert(this.ctx.db, {
      plate,
      type,
      tareKg: Math.round((spec.tareKg[0] + spec.tareKg[1]) / 2),
      maxPayloadKg: Math.round((spec.payloadKg[0] + spec.payloadKg[1]) / 2),
      maxGrossKg: 40000,
      driverId,
      createdAt: this.ctx.clock.now(),
    });
  }
}

/** Куда вернуть задержанный визит: на шаг, который он ещё не прошёл. */
function resumeStatus(v: VisitRow): VisitStatus {
  if (v.weigh1At === null) return 'at_gate';
  if (v.processingAt === null) return 'weigh_in';
  return 'processing';
}

function parseStatuses(raw: string | undefined): readonly VisitStatus[] | null {
  if (raw === undefined || raw === '' || raw === 'all') return null;
  if (raw === 'active') return ACTIVE_STATUSES;
  const parts = raw.split(',').map((s) => s.trim());
  const statuses = parts.filter((s): s is VisitStatus => (VISIT_STATUSES as readonly string[]).includes(s));
  if (statuses.length !== parts.length) throw new AppError('validation', 'Unknown visit status', { status: raw });
  return statuses;
}
