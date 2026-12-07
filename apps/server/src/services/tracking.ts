/**
 * Слежение за машиной в пути: GPS-пинги → прогноз прибытия (domain/eta), «Выехал» без GPS,
 * счисление при молчании GPS, геозона завода (≤ 1,5 км — прибыл), подозрение на поломку
 * (стоит дольше 20 мин — вопрос водителю, без ответа 10 мин — тревога диспетчеру),
 * обучение поправки водителя и профиля маршрута после приезда.
 */
import type { EtaDTO } from '@tz/shared';
import { MINUTE, isFinalStatus, toLocalParts } from '@tz/shared';
import { AppError } from '../core/errors';
import { toVisitDTO } from '../db/mappers';
import { driversRepo, pingsRepo, routesRepo, visitsRepo } from '../db/repos';
import type { EtaState } from '../db/schema';
import type { VisitRow } from '../db/types';
import {
  deadReckonEta,
  etaFromDeparture,
  etaFromSchedule,
  initialEtaState,
  isGpsSilent,
  learnFromArrival,
  pLateWithFloor,
  updateEtaFromPing,
  updateSpeedProfile,
  withArrivalFloor,
  type EtaContext,
  type EtaEstimate,
} from '../domain/eta';
import type { EtaParams } from '../domain/params';
import { alertKey, type AlertService } from './alerts';
import { SYSTEM_ACTOR, type Actor, type ServiceContext } from './context';
import { etaFields } from './eta-fields';
import type { EtaModels } from './eta-models';
import type { NotificationService } from './notifications';
import { lastDriverActions } from './queries';
import type { SettingsService } from './settings';
import type { VisitStore } from './visit-store';

export interface PingInput {
  lat: number;
  lon: number;
  speedKmh?: number | null;
  accuracyM?: number | null;
}

export interface PingResult {
  eta: EtaDTO;
  /** Опоздание подтверждено гистерезисом — пора перепланировать. */
  lateConfirmed: boolean;
  arrived: boolean;
}

/** Пинги с точностью хуже не двигают прогноз (телефон в здании, A-GPS без спутников). */
const MAX_PING_ACCURACY_M = 1000;
/** Сколько ждать ответа водителя на «Машина стоит — всё в порядке?» до тревоги диспетчеру. */
const STOP_CHECK_ANSWER_MS = 10 * MINUTE;
/** Прогноз «по расписанию» пересчитываем только для окон в ближайшие часы. */
const SCHEDULE_REFRESH_AHEAD_MS = 3 * 60 * MINUTE;
/** Сколько машина должна проехать по GPS после «опаздываю» в пути, чтобы прогноз снова шёл по факту. */
const REPORTED_FLOOR_RELEASE_M = 2000;

export class TrackingService {
  constructor(
    private readonly ctx: ServiceContext,
    private readonly settings: SettingsService,
    private readonly visits: VisitStore,
    private readonly eta: EtaModels,
    private readonly alerts: AlertService,
    private readonly notifications: NotificationService,
  ) {}

  ping(visitId: string, input: PingInput, actor: Actor): PingResult {
    const now = this.ctx.clock.now();
    return this.ctx.uow.run(() => {
      const visit = this.visits.get(visitId);
      // Обещание водителю: место видим только в рейсе — после выезда с завода не храним ни точки.
      if (isFinalStatus(visit.status)) {
        throw new AppError('invalid_transition', 'Trip is finished', { status: visit.status });
      }
      pingsRepo.insert(this.ctx.db, {
        visitId,
        at: now,
        lat: input.lat,
        lon: input.lon,
        speedKmh: input.speedKmh ?? null,
        accuracyM: input.accuracyM ?? null,
      });
      const tracked = visit.status === 'booked' || visit.status === 'en_route';
      const precise = input.accuracyM == null || input.accuracyM <= MAX_PING_ACCURACY_M;
      if (!tracked || !precise) return { eta: this.etaOf(visit), lateConfirmed: false, arrived: false };

      const driver = driversRepo.getById(this.ctx.db, visit.driverId);
      const ctx = this.eta.context(visit, driver, input);
      const update = updateEtaFromPing(visit.etaState, { at: now, ...input }, ctx, this.etaParams());
      if (!update) return { eta: this.etaOf(visit), lateConfirmed: false, arrived: false };

      const floor = floorAfterPing(visit, update.state);
      const fields = {
        ...etaFields(withArrivalFloor(update.estimate, floor.at, ctx)),
        etaState: { ...update.state, reportedArrivalAt: floor.at, reportedAlongM: floor.alongM },
      };
      const change = { actor, cause: 'gps' };
      let row =
        visit.status === 'booked'
          ? this.visits.transition(visitId, 'en_route', { ...fields, departedAt: visit.departedAt ?? now }, change)
          : this.visits.update(visitId, fields, change, null);
      if (update.arrived) row = this.markArrived(visitId, actor, 'geofence', true);
      else if (update.lateConfirmed) this.raiseLateRisk(row, update.estimate);
      return { eta: this.etaOf(row), lateConfirmed: update.lateConfirmed && !update.arrived, arrived: update.arrived };
    });
  }

  /**
   * «Выехал»: прогноз по истории маршрута, пока не пришёл GPS. departedAt — когда водитель нажал
   * кнопку (без сети телефон отправит нажатие позже), по умолчанию — сейчас.
   * «Опаздываю» до выезда говорило о том, когда водитель выедет; раз выехал — прогноз ведёт сама
   * поездка (иначе водитель и диспетчер видели бы «приедет 10:00», пока машина в 2 км от завода).
   */
  depart(visitId: string, actor: Actor, departedAt: number = this.ctx.clock.now()): VisitRow {
    return this.ctx.uow.run(() => {
      const visit = this.visits.get(visitId);
      if (visit.status === 'en_route') return visit;
      const now = this.ctx.clock.now();
      const driver = driversRepo.getById(this.ctx.db, visit.driverId);
      const ctx = this.eta.context(visit, driver);
      const estimate = etaFromDeparture(departedAt, now, {}, ctx, this.ctx.params.eta);
      const forgetReport =
        visit.etaState && reportedArrivalOf(visit) !== null
          ? { etaState: { ...visit.etaState, reportedArrivalAt: null, reportedAlongM: null } }
          : {};
      return this.visits.transition(
        visitId,
        'en_route',
        { departedAt, ...forgetReport, ...(estimate ? etaFields(estimate) : {}) },
        { actor, cause: 'depart', data: departedAt === now ? {} : { departedAt } },
      );
    });
  }

  /**
   * «Опаздываю»: водитель приедет не раньше arrivalAt. Прогноз сразу учитывает его слова и помнит их
   * после переноса окна — иначе по прежнему прогнозу ИИ тут же предложил бы вернуть старое окно.
   * null — забыть (поломка устранена: прежнее опоздание больше не про эту поездку).
   */
  reportArrival(visitId: string, arrivalAt: number | null, actor: Actor): VisitRow {
    return this.ctx.uow.run(() => {
      const visit = this.visits.get(visitId);
      const state = visit.etaState ?? initialEtaState();
      const etaState = {
        ...state,
        reportedArrivalAt: arrivalAt,
        // В пути запоминаем, где машина была в момент слов (см. floorAfterPing); до выезда не нужно.
        reportedAlongM: arrivalAt !== null && visit.status === 'en_route' ? state.lastAlongM : null,
      };
      const deadline = visit.slotEnd === null ? null : visit.slotEnd + this.settings.get().graceMin * MINUTE;
      const floor = (at: number | null) => (at === null || arrivalAt === null ? at : Math.max(at, arrivalAt));
      const fields =
        visit.etaAt === null
          ? {}
          : {
              etaAt: floor(visit.etaAt),
              etaP10At: floor(visit.etaP10At),
              etaP90At: floor(visit.etaP90At),
              etaPLate: pLateWithFloor(visit.etaPLate, arrivalAt, deadline),
            };
      return this.visits.update(visitId, { ...fields, etaState }, { actor, cause: 'eta.reported' }, null);
    });
  }

  /**
   * Машина у завода (геозона, кнопка демо, камера раньше геозоны не считается — там свой путь).
   * learn — обучать поправку водителя и профиль маршрута (только по настоящей поездке с GPS).
   */
  markArrived(visitId: string, actor: Actor, cause: string, learn: boolean): VisitRow {
    return this.ctx.uow.run(() => {
      const visit = this.visits.get(visitId);
      const now = this.ctx.clock.now();
      if (learn) this.learn(visit, now);
      const row = this.visits.transition(
        visitId,
        'arrived',
        {
          arrivedAt: now,
          // Доехал — значит, поломка позади, даже если водитель не нажал «Устранил»: иначе машину
          // не вызвали бы никогда. Приоритет 'breakdown' в priorityReasons остаётся.
          breakdownAt: null,
          pointId: 'parking',
          etaAt: now,
          etaP10At: now,
          etaP90At: now,
          etaPLate: null,
          etaDistanceKm: 0,
          etaSpeedKmh: 0,
          etaLat: this.eta.destination.lat,
          etaLon: this.eta.destination.lon,
          etaStopped: false,
          etaUpdatedAt: now,
        },
        { actor, cause, data: { cause } },
      );
      this.alerts.resolveByKey(alertKey('late_risk', visitId));
      if (visit.breakdownAt !== null) this.alerts.resolveByKey(alertKey('breakdown', visitId));
      return row;
    });
  }

  /** Фоновое уточнение прогнозов без новых пингов (вызывается планировщиком раз в минуту). */
  refresh(now: number): void {
    for (const visit of visitsRepo.listActive(this.ctx.db)) {
      try {
        const estimate = this.backgroundEstimate(visit, now);
        if (estimate) this.applyBackground(visit, estimate);
      } catch (err) {
        this.ctx.log.error({ err, visitId: visit.id }, 'eta refresh failed');
      }
    }
  }

  /** Машина стоит в пути: спросить водителя, а если молчит — сообщить диспетчеру. */
  checkStops(now: number): void {
    const candidates = visitsRepo
      .listActive(this.ctx.db)
      .filter((v) => v.status === 'en_route' && v.breakdownAt === null && v.etaState?.stationarySince != null);
    const lastActions = lastDriverActions(this.ctx.db, candidates.map((v) => v.id));
    for (const v of candidates) {
      const since = v.etaState!.stationarySince!;
      if (now - since < this.ctx.params.eta.suspectedBreakdownMs || this.isNightRest(now)) continue;
      if (v.stopCheckAt === null || v.stopCheckAt < since) {
        this.askStopCheck(v, now, since);
      } else if (now - v.stopCheckAt >= STOP_CHECK_ANSWER_MS && (lastActions.get(v.id) ?? 0) < v.stopCheckAt) {
        this.alerts.raise({
          type: 'stopped_vehicle',
          severity: 'warning',
          visitId: v.id,
          plate: v.plate,
          dedupeKey: alertKey('stopped_vehicle', `${v.id}:${since}`),
          params: { stoppedMin: Math.round((now - since) / MINUTE), lat: v.etaLat, lon: v.etaLon },
        });
      }
    }
  }

  private askStopCheck(v: VisitRow, now: number, since: number): void {
    this.ctx.uow.run(() => {
      this.visits.update(v.id, { stopCheckAt: now }, { actor: SYSTEM_ACTOR, cause: 'stop_check' }, 'stop_check');
      this.notifications.notify(v.driverId, v.id, 'stop_check', { stoppedMin: Math.round((now - since) / MINUTE) });
    });
  }

  private backgroundEstimate(visit: VisitRow, now: number): EtaEstimate | null {
    const ctx = (): EtaContext => this.eta.context(visit, driversRepo.getById(this.ctx.db, visit.driverId));
    const floored = (estimate: EtaEstimate | null, c: EtaContext) =>
      estimate === null ? null : withArrivalFloor(estimate, reportedArrivalOf(visit), c);
    if (visit.status === 'en_route') {
      if (visit.etaState && visit.etaState.lastPingAt !== null) {
        if (!isGpsSilent(visit.etaState, now, this.ctx.params.eta)) return null;
        const c = ctx();
        return floored(deadReckonEta(visit.etaState, now, c, this.etaParams())?.estimate ?? null, c);
      }
      if (visit.departedAt === null) return null;
      const c = ctx();
      return floored(etaFromDeparture(visit.departedAt, now, {}, c, this.ctx.params.eta), c);
    }
    if (visit.status === 'booked' && visit.slotStart !== null && visit.slotStart - now <= SCHEDULE_REFRESH_AHEAD_MS) {
      const c = ctx();
      return floored(etaFromSchedule(visit.slotStart, now, {}, c, this.ctx.params.eta), c);
    }
    return null;
  }

  /** Порог гистерезиса опоздания — настройка диспетчера «Порог риска опоздания», а не константа. */
  private etaParams(): EtaParams {
    return { ...this.ctx.params.eta, lateP: this.settings.get().pLateThreshold };
  }

  /** Публикуем только заметные изменения: минута прогноза или процент риска опоздания. */
  private applyBackground(visit: VisitRow, estimate: EtaEstimate): void {
    const fields = etaFields(estimate);
    const sameMinute = Math.round((fields.etaAt ?? 0) / MINUTE) === Math.round((visit.etaAt ?? 0) / MINUTE);
    const samePLate = Math.round((fields.etaPLate ?? -1) * 100) === Math.round((visit.etaPLate ?? -1) * 100);
    if (sameMinute && samePLate && fields.etaStopped === visit.etaStopped) return;
    this.visits.update(visit.id, fields, { actor: SYSTEM_ACTOR, cause: 'eta.refresh' }, null);
  }

  private raiseLateRisk(visit: VisitRow, estimate: EtaEstimate): void {
    this.alerts.raise({
      type: 'late_risk',
      severity: 'warning',
      visitId: visit.id,
      plate: visit.plate,
      materialId: visit.materialId,
      params: {
        etaAt: estimate.at,
        pLate: estimate.pLate === null ? null : Math.round(estimate.pLate * 100) / 100,
        slotStart: visit.slotStart,
      },
    });
  }

  private learn(visit: VisitRow, arrivedAt: number): void {
    const state = visit.etaState;
    if (!state || state.lastPingAt === null) return;
    const driver = driversRepo.getById(this.ctx.db, visit.driverId);
    const route = this.eta.routeForSupplier(visit.supplierId);
    const kappa2 = route?.row.kappa2 ?? this.ctx.params.eta.defaultKappa2;
    const learned = learnFromArrival(
      state,
      arrivedAt,
      { bias: driver?.etaBias ?? 0, n: driver?.etaBiasN ?? 0 },
      kappa2,
      this.ctx.params.eta,
    );
    if (driver) driversRepo.update(this.ctx.db, driver.id, { etaBias: learned.bias.bias, etaBiasN: learned.bias.n });
    if (!route) return;
    const speedProfile =
      visit.departedAt === null
        ? route.row.speedProfile
        : updateSpeedProfile(
            route.row.speedProfile,
            { startAt: visit.departedAt, endAt: arrivedAt, distanceM: route.model.line.totalM },
            this.settings.get().utcOffsetMin,
            this.ctx.params.eta,
          );
    routesRepo.updateLearning(this.ctx.db, route.row.id, { kappa2: learned.kappa2, speedProfile });
    this.eta.forgetRoute(route.row.id);
  }

  private isNightRest(now: number): boolean {
    const p = this.ctx.params.eta;
    const hour = toLocalParts(now, this.settings.get().utcOffsetMin).hour;
    return p.nightRestStartHour > p.nightRestEndHour
      ? hour >= p.nightRestStartHour || hour < p.nightRestEndHour
      : hour >= p.nightRestStartHour && hour < p.nightRestEndHour;
  }

  private etaOf(visit: VisitRow): EtaDTO {
    return toVisitDTO({ visit, driver: null, supplier: null, waybill: null }).eta;
  }
}

function reportedArrivalOf(visit: VisitRow): number | null {
  return visit.etaState?.reportedArrivalAt ?? null;
}

/**
 * Нижняя граница «опаздываю» после очередного пинга. Первый пинг до выезда — это и есть выезд:
 * сказанное до него снимается (как в depart). Сказанное в пути держится, пока GPS не покажет, что
 * машина после слов проехала REPORTED_FLOOR_RELEASE_M: значит, едет, и прогноз снова по факту —
 * пробку или медленную дорогу GPS увидит сам по скорости. Точка отсчёта без GPS — первый пинг после слов.
 */
function floorAfterPing(visit: VisitRow, next: EtaState): { at: number | null; alongM: number | null } {
  const at = reportedArrivalOf(visit);
  if (at === null || visit.status !== 'en_route') return { at: null, alongM: null };
  const base = visit.etaState?.reportedAlongM ?? null;
  if (next.lastAlongM === null) return { at, alongM: base };
  if (base === null) return { at, alongM: next.lastAlongM };
  return next.lastAlongM - base >= REPORTED_FLOOR_RELEASE_M ? { at: null, alongM: null } : { at, alongM: base };
}
