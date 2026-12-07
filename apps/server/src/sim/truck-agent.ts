/**
 * Симулируемая машина вне завода: запись на окно, накладная, выезд, дорога с GPS (смартфон) или
 * с SMS-командами (кнопочный телефон), опоздания, поломка, ответы на уведомления. На территории
 * машину ведёт площадка (site.ts); после выезда водитель бронирует следующий рейс, если успевает.
 *
 * Всё — публичными методами сервисов с исполнителем 'sim', как это делал бы живой водитель.
 */
import type { DriverNotificationDTO, SlotDTO, VisitDTO, VisitStatus } from '@tz/shared';
import { HOUR, MINUTE, formatHm, isFinalStatus, isPreGateStatus } from '@tz/shared';
import { SIM_ACTOR } from '../services';
import type { VisitRow } from '../db/types';
import { designCargo, withInflatedWaybill, type CargoPlan } from './cargo';
import { attempt, type SimContext } from './context';
import { LIVE_BOOKING_HEADROOM, type PlannedTrip } from './day-plan';
import {
  advanceDrive,
  departureFor,
  estimateArrival,
  planDriveProfile,
  positionOf,
  remainingM,
  startDrive,
  type DriveProfile,
  type DriveState,
} from './motion';
import { behaviorFor, type PersonaBehavior } from './personas';
import { randomMinutes, rngFor, type Rng } from './random';
import type { SimRoute, SimTruck } from './world';

const PING_PERIOD_MS = MINUTE;
/**
 * У ворот пингуем чаще бюджета: пропустить зону прибытия — значит не «приехать». Учащаем пинги
 * на 200 м раньше её границы (радиус — из ГИС-слоя площадки, 1,5 км).
 */
const GEOFENCE_PING_MARGIN_M = 200;
const MIN_PING_INTERVAL_MS = 20_000;
const GPS_NOISE_M = 6;
const METERS_PER_DEG_LAT = 111_320;
/** «1» ближе чем за 3 ч до окна сервис понимает как «выехал», раньше — как «приеду». */
const SMS_DEPART_WINDOW_MS = 3 * HOUR;
/** Окно подходит, если машина успевает не позже чем через 15 мин после его начала. */
const SLOT_LATENESS_OK_MS = 15 * MINUTE;
const BOOKING_RETRY_MS = 10 * MINUTE;
/** На предложение «раньше» соглашаются, если в окне осталось хотя бы столько времени. */
const OFFER_MIN_REMAINING_MS = 5 * MINUTE;
const MAX_BOOKING_ATTEMPTS = 3;
/** Сколько переходов фаз за один шаг — при большом dt машина проходит несколько этапов сразу. */
const MAX_TRANSITIONS_PER_STEP = 8;
/** Окна, начинающиеся раньше, жюри уже не предлагаются: в них запас живой записи не держим. */
const LIVE_BOOKING_HORIZON_MS = 30 * MINUTE;
/** Уступить окно живой записи может только тот, кому до выезда ещё не меньше этого. */
const YIELD_BEFORE_DEPART_MS = 10 * MINUTE;
/** Ждать открытия резерва окна можно, если после записи до выезда останется хотя бы столько. */
const RESERVE_WAIT_LEAD_MS = 15 * MINUTE;

/** Решение водителя симулятора о записи: окно, подождать (до момента) или окон нет. */
type SlotPick = { kind: 'slot'; start: number } | { kind: 'wait'; until: number } | { kind: 'none' };

/**
 * Окно остаётся с запасом для живой записи (телефоны жюри), если машина симулятора займёт в нём
 * ещё одно место. Окна ближе получаса — уже не для записи с телефона.
 */
export function keepsLiveHeadroom(slot: Pick<SlotDTO, 'start' | 'capacity' | 'booked'>, now: number): boolean {
  if (slot.start < now + LIVE_BOOKING_HORIZON_MS) return true;
  return slot.capacity - slot.booked - 1 >= LIVE_BOOKING_HEADROOM;
}

/** В окне для живой записи уже меньше запаса (кто-то занял его места). */
export function lacksLiveHeadroom(slot: Pick<SlotDTO, 'start' | 'capacity' | 'booked'>, now: number): boolean {
  return slot.start >= now + LIVE_BOOKING_HORIZON_MS && slot.capacity - slot.booked < LIVE_BOOKING_HEADROOM;
}

type TripPhase = 'scheduled' | 'booked' | 'driving' | 'broken' | 'at_plant' | 'closed';

interface BreakdownState {
  readonly haltAtM: number;
  readonly noticeMs: number;
  readonly repairMs: number;
  haltedAt: number | null;
  reportedAt: number | null;
  repairUntil: number | null;
}

interface PendingReply {
  readonly at: number;
  readonly notification: DriverNotificationDTO;
}

export interface TripRun {
  readonly trip: PlannedTrip;
  readonly behavior: PersonaBehavior;
  readonly rng: Rng;
  readonly gpsRng: Rng;
  readonly route: SimRoute;
  readonly profile: DriveProfile;
  cargo: CargoPlan;
  phase: TripPhase;
  bookAt: number;
  /** Раньше этого водитель не может выехать: вернулся с завода и загрузился. */
  readonly readyAt: number | null;
  bookingAttempts: number;
  waybillId: string | null;
  visitId: string | null;
  departAt: number | null;
  delayReported: boolean;
  smsDeparted: boolean;
  drive: DriveState | null;
  breakdown: BreakdownState | null;
  lastPingAt: number | null;
  nextPingAt: number;
  /** Множитель скорости (сценарий «молча опаздывает»). */
  slowdown: number;
  offersAnswered: number;
  replies: PendingReply[];
  closedStatus: VisitStatus | null;
  closedAt: number | null;
}

export class TruckAgent {
  private leg = -1;
  private dayOver = false;
  run: TripRun | null = null;

  constructor(
    readonly truck: SimTruck,
    private readonly trips: readonly PlannedTrip[],
    private readonly firstBookingAt: number | null,
    private readonly dateKey: string,
  ) {}

  get visitId(): string | null {
    return this.run?.visitId ?? null;
  }

  /** Машина в пути к заводу (для сценариев «поломка», «молча опаздывает»). */
  isDriving(): boolean {
    return this.run?.phase === 'driving';
  }

  step(now: number, ctx: SimContext): void {
    for (let i = 0; i < MAX_TRANSITIONS_PER_STEP; i++) {
      if (!this.advance(now, ctx)) break;
    }
    if (this.run) this.answerNotifications(this.run, now, ctx);
  }

  /** Статус визита изменился (событие сервисов). Только отметки — действия в следующем шаге. */
  onVisitStatus(visitId: string, status: VisitStatus, now: number): void {
    const run = this.run;
    if (!run || run.visitId !== visitId) return;
    if (isFinalStatus(status)) {
      run.phase = 'closed';
      run.closedStatus = status;
      run.closedAt = now;
    } else if (!isPreGateStatus(status) || status === 'arrived' || status === 'called') {
      if (run.phase === 'booked' || run.phase === 'driving' || run.phase === 'broken') run.phase = 'at_plant';
    }
  }

  /** Уведомление в приложении. Кнопочный телефон видит только SMS — на них отвечает командами сам сервис. */
  onNotification(notification: DriverNotificationDTO, now: number): void {
    const run = this.run;
    if (!run || run.visitId !== notification.visitId || this.truck.device !== 'app') return;
    const handled = ['offer_earlier', 'stop_check', 'confirm_request'];
    if (!handled.includes(notification.kind)) return;
    run.replies.push({ at: now + randomMinutes(run.rng, 0.3, 2), notification });
  }

  // ───────────────────────────── Ручки сценариев ─────────────────────────────

  /** Поломка прямо сейчас: машина встаёт, водитель сразу жмёт «Поломка». */
  breakDownNow(now: number, ctx: SimContext): boolean {
    const run = this.run;
    if (!run || run.phase !== 'driving' || !run.drive) return false;
    run.breakdown = {
      haltAtM: run.drive.distanceM,
      noticeMs: 0,
      repairMs: randomMinutes(run.rng, 40, 90),
      haltedAt: now,
      reportedAt: null,
      repairUntil: null,
    };
    run.phase = 'broken';
    this.whileBroken(run, now, ctx);
    return run.breakdown.reportedAt !== null;
  }

  slowDown(factor: number): void {
    if (this.run) this.run.slowdown = factor;
  }

  /** Накладная прежняя, а в кузове меньше: declared = факт × (1 + bias). */
  inflateWaybill(bias: number): void {
    if (this.run) this.run.cargo = withInflatedWaybill(this.run.cargo, bias);
  }

  // ───────────────────────────── Этапы рейса ─────────────────────────────

  private advance(now: number, ctx: SimContext): boolean {
    const run = this.run;
    if (!run) return this.dayOver ? false : this.openLeg(now, ctx, null);
    switch (run.phase) {
      case 'scheduled':
        return now >= run.bookAt && this.book(run, now, ctx);
      case 'booked':
        return this.whileBooked(run, now, ctx);
      case 'driving':
        return this.whileDriving(run, now, ctx);
      case 'broken':
        return this.whileBroken(run, now, ctx);
      case 'at_plant':
        return false;
      case 'closed':
        return this.openLeg(now, ctx, run);
    }
  }

  private openLeg(now: number, ctx: SimContext, previous: TripRun | null): boolean {
    if (previous?.closedStatus === 'no_show') return this.endDay();
    this.leg += 1;
    const trip = this.trips[this.leg];
    if (!trip) return this.endDay();
    const route = ctx.world.route(this.truck.supplierId);
    if (!route) throw new Error(`No route for supplier ${this.truck.supplierId}`);
    const rng = rngFor(this.dateKey, 'trip', trip.id);
    const behavior = behaviorFor(trip.persona, this.truck.device, rng);
    const profile = planDriveProfile(route, this.truck.etaBias, rng);
    const cargo = designCargo(this.truck, rng);
    const closedAt = previous?.closedAt ?? now;
    const bookAt = previous ? closedAt + randomMinutes(rng, 5, 20) : (this.firstBookingAt ?? now);
    const readyAt = previous ? closedAt + route.typicalMinutes * MINUTE + randomMinutes(rng, 25, 45) : null;
    this.run = {
      trip,
      behavior,
      rng,
      gpsRng: rngFor(this.dateKey, 'gps', trip.id),
      route,
      profile,
      cargo,
      phase: 'scheduled',
      bookAt,
      readyAt,
      bookingAttempts: 0,
      waybillId: null,
      visitId: null,
      departAt: null,
      delayReported: false,
      smsDeparted: false,
      drive: null,
      breakdown: null,
      lastPingAt: null,
      nextPingAt: 0,
      slowdown: 1,
      offersAnswered: 0,
      replies: [],
      closedStatus: null,
      closedAt: null,
    };
    return true;
  }

  private endDay(): false {
    this.dayOver = true;
    this.run = null;
    return false;
  }

  private book(run: TripRun, now: number, ctx: SimContext): boolean {
    const pick = this.pickSlot(run, now, ctx);
    if (pick.kind === 'none') return this.endDay();
    if (pick.kind === 'wait') {
      run.bookAt = pick.until;
      return false;
    }
    const slotStart = pick.start;
    run.waybillId ??= ctx.desk.issue(ctx.services, {
      plate: this.truck.plate,
      driverId: this.truck.driverId,
      supplierId: this.truck.supplierId,
      materialId: this.truck.materialId,
      declaredNetKg: run.cargo.declaredKg,
    });
    const visit = this.submitBooking(run, slotStart, ctx);
    if (!visit) {
      run.bookingAttempts += 1;
      if (run.bookingAttempts >= MAX_BOOKING_ATTEMPTS) return this.endDay();
      run.bookAt = now + BOOKING_RETRY_MS;
      return false;
    }
    ctx.stats.bookings += 1;
    run.visitId = visit.id;
    run.phase = 'booked';
    run.departAt = this.departureTime(run, visit.slotStart ?? slotStart, now, ctx);
    return true;
  }

  /**
   * Окно, которое выбирает водитель: желаемое по плану (или ближайшее, к которому он успеет после
   * прошлого рейса) — если в нём остаётся запас живой записи, иначе ближайшее такое позже.
   * Как человек с подсказками ИИ. Если желаемое окно занято «до запаса», но за 2 ч до начала у него
   * откроется резерв, а выехать он всё равно успеет, — водитель записывается тогда, а не едет позже.
   */
  private pickSlot(run: TripRun, now: number, ctx: SimContext): SlotPick {
    let desired = run.trip.desiredSlotStart;
    if (run.readyAt !== null) {
      const earliest = estimateArrival(run.route, run.profile, ctx.env, Math.max(now, run.readyAt));
      desired = Math.max(desired, earliest - SLOT_LATENESS_OK_MS);
    }
    const query = {
      date: ctx.plan.dateKey,
      materialId: this.truck.materialId,
      supplierId: this.truck.supplierId,
    };
    const offer = attempt(ctx, 'slots', () => ctx.services.booking.slots(query, this.truck.driverId));
    const fitting = (offer?.slots ?? [])
      .filter((s) => s.available && s.start >= desired - SLOT_LATENESS_OK_MS)
      .sort((a, b) => a.start - b.start);
    const roomy = fitting.find((s) => keepsLiveHeadroom(s, now));
    const wanted = fitting[0];
    if (wanted && (roomy === undefined || roomy.start > wanted.start)) {
      const until = this.reserveOpensFor(run, wanted.start, now, ctx);
      if (until !== null) return { kind: 'wait', until };
    }
    return roomy ? { kind: 'slot', start: roomy.start } : { kind: 'none' };
  }

  /**
   * Когда у окна откроется резерв (за 2 ч до начала), если до этого ещё ждать и водитель успеет
   * записаться и выехать к окну; иначе null.
   */
  private reserveOpensFor(run: TripRun, slotStart: number, now: number, ctx: SimContext): number | null {
    const opensAt = slotStart - ctx.services.ctx.params.slots.reserveReleaseMs + MINUTE;
    if (opensAt <= now) return null;
    const leaveBy = departureFor(run.route, run.profile, ctx.env, slotStart) - RESERVE_WAIT_LEAD_MS;
    return opensAt <= leaveBy ? opensAt : null;
  }

  /** Перенос в окно toSlotStart не съест запас живой записи (жюри в нём ещё может записаться). */
  private leavesLiveHeadroom(toSlotStart: number, now: number, ctx: SimContext): boolean {
    const day = attempt(ctx, 'day overview', () => ctx.services.booking.dayOverview(now)) ?? [];
    const target = day.find((s) => s.start === toSlotStart);
    return target === undefined || keepsLiveHeadroom(target, now);
  }

  /**
   * ИИ перенёс в окно slotStart чужую опаздывающую машину, и для живой записи осталось меньше
   * двух мест. Водитель, который ещё не выехал, сам выбирает окно позже, где места есть («Выбрать
   * другое» в приложении). true — освободил место.
   */
  yieldWindow(slotStart: number, now: number, ctx: SimContext): boolean {
    const run = this.run;
    if (!run || run.phase !== 'booked' || run.visitId === null) return false;
    if (run.departAt !== null && run.departAt <= now + YIELD_BEFORE_DEPART_MS) return false;
    const visit = this.visit(run, ctx);
    if (!visit || visit.status !== 'booked' || visit.slotStart !== slotStart) return false;
    const query = { date: ctx.plan.dateKey, materialId: this.truck.materialId, supplierId: this.truck.supplierId };
    const offer = attempt(ctx, 'slots', () => ctx.services.booking.slots(query, this.truck.driverId));
    const target = (offer?.slots ?? [])
      .filter((s) => s.available && s.start > slotStart && keepsLiveHeadroom(s, now))
      .sort((a, b) => a.start - b.start)[0];
    if (!target) return false;
    const moved = attempt(ctx, 'reschedule for live headroom', () =>
      ctx.services.driver.reschedule(visit.id, target.start, SIM_ACTOR),
    );
    if (!moved) return false;
    run.departAt = this.departureTime(run, target.start, now, ctx);
    return true;
  }

  private submitBooking(run: TripRun, slotStart: number, ctx: SimContext): VisitDTO | null {
    const t = this.truck;
    const input = {
      plate: t.plate,
      materialId: t.materialId,
      supplierId: t.supplierId,
      waybillId: run.waybillId,
      slotStart,
    };
    switch (t.channel) {
      case 'app':
        return attempt(ctx, 'book in app', () => ctx.services.driver.book(t.driverId, input, SIM_ACTOR));
      case 'call':
        return attempt(ctx, 'book by phone call', () =>
          ctx.services.dispatch.create(
            { ...input, phone: t.phone, driverName: t.driverName, channel: 'call' },
            SIM_ACTOR,
          ),
        );
      case 'sms': {
        // Кнопочный телефон: «ЗАПИСЬ 245KZA02 09:00» → три варианта окон → «1».
        const hm = formatHm(slotStart, ctx.services.settings.get().utcOffsetMin);
        this.sms(ctx, `ЗАПИСЬ ${t.plate} ${hm}`);
        this.sms(ctx, '1');
        const visit =
          attempt(ctx, 'current visit', () => ctx.services.driver.current(t.driverId))?.visit ?? null;
        return visit && visit.status === 'booked' && visit.waybillId === run.waybillId ? visit : null;
      }
    }
  }

  /** Когда выезжать: к окну со сдвигом персоны, но не раньше, чем вернётся и загрузится. */
  private departureTime(run: TripRun, slotStart: number, now: number, ctx: SimContext): number | null {
    if (!run.behavior.departs) return null;
    const arriveAt = slotStart + run.behavior.arrivalOffsetMin * MINUTE;
    let departAt = departureFor(run.route, run.profile, ctx.env, arriveAt);
    if (run.readyAt !== null) departAt = Math.max(departAt, run.readyAt);
    return Math.max(departAt, now);
  }

  private whileBooked(run: TripRun, now: number, ctx: SimContext): boolean {
    if (this.reportDelayIfDue(run, now, ctx)) return true;
    if (run.departAt === null || now < run.departAt) return false;
    const visit = this.visit(run, ctx);
    if (!visit || isFinalStatus(visit.status)) return false;
    run.drive = startDrive(run.departAt);
    run.phase = 'driving';
    run.nextPingAt = now;
    const plan = run.behavior.breakdown;
    run.breakdown = plan
      ? {
          haltAtM: run.route.line.totalM * plan.atFraction,
          noticeMs: plan.noticeMin * MINUTE,
          repairMs: plan.repairMin * MINUTE,
          haltedAt: null,
          reportedAt: null,
          repairUntil: null,
        }
      : null;
    if (this.truck.device === 'app') {
      if (visit.status === 'booked')
        attempt(ctx, 'depart', () => ctx.services.driver.depart(visit.id, SIM_ACTOR));
    } else {
      this.smsDepartIfDue(run, now, ctx);
    }
    return true;
  }

  private whileDriving(run: TripRun, now: number, ctx: SimContext): boolean {
    const drive = run.drive;
    if (!drive) return false;
    if (this.reportDelayIfDue(run, now, ctx)) return true;
    if (this.truck.device === 'sms') this.smsDepartIfDue(run, now, ctx);
    const b = run.breakdown;
    const step = advanceDrive(drive, run.route, run.profile, ctx.env, now, {
      haltAtM: b && b.haltedAt === null ? b.haltAtM : null,
      slowdown: run.slowdown,
    });
    if (step.haltedAt !== null && b) {
      b.haltedAt = step.haltedAt;
      run.phase = 'broken';
      return true;
    }
    if (step.arrivedAt !== null) {
      this.reachPlant(run, now, ctx);
      return true;
    }
    if (this.truck.device === 'app') this.pingIfDue(run, now, ctx);
    return false;
  }

  private whileBroken(run: TripRun, now: number, ctx: SimContext): boolean {
    const b = run.breakdown;
    if (!b || b.haltedAt === null || !run.drive) return false;
    if (b.reportedAt === null && now >= b.haltedAt + b.noticeMs) {
      b.reportedAt = now;
      b.repairUntil = now + b.repairMs;
      if (this.truck.device === 'app')
        attempt(ctx, 'breakdown', () => ctx.services.driver.breakdown(run.visitId!, SIM_ACTOR));
      else this.sms(ctx, '3');
      return true;
    }
    if (b.repairUntil !== null && now >= b.repairUntil) {
      if (this.truck.device === 'app')
        attempt(ctx, 'resume', () => ctx.services.driver.resume(run.visitId!, SIM_ACTOR));
      else this.sms(ctx, '1');
      run.drive.at = Math.max(run.drive.at, b.repairUntil);
      run.phase = 'driving';
      return true;
    }
    if (this.truck.device === 'app') this.pingIfDue(run, now, ctx);
    return false;
  }

  /** Конец маршрута: смартфон отмечается геозоной по GPS, кнопочный — на буферной стоянке. */
  private reachPlant(run: TripRun, now: number, ctx: SimContext): void {
    if (this.truck.device === 'app') this.ping(run, now, ctx);
    const visit = this.visit(run, ctx);
    if (run.phase !== 'driving') return;
    run.phase = 'at_plant';
    if (visit && (visit.status === 'booked' || visit.status === 'en_route')) {
      const cause = this.truck.device === 'app' ? 'geofence' : 'parking_checkin';
      attempt(ctx, 'arrive', () => ctx.services.tracking.markArrived(visit.id, SIM_ACTOR, cause, false));
    }
  }

  private reportDelayIfDue(run: TripRun, now: number, ctx: SimContext): boolean {
    const report = run.behavior.delayReport;
    if (!report || run.delayReported) return false;
    const visit = this.visit(run, ctx);
    if (!visit || visit.slotStart === null || now < visit.slotStart - report.leadMin * MINUTE) return false;
    run.delayReported = true;
    if (visit.status !== 'booked' && visit.status !== 'en_route') return false;
    if (this.truck.device === 'app') {
      attempt(ctx, 'delay', () => ctx.services.driver.delay(visit.id, report.minutes, SIM_ACTOR));
    } else {
      this.sms(ctx, `2 ${report.minutes}`);
    }
    return true;
  }

  private smsDepartIfDue(run: TripRun, now: number, ctx: SimContext): void {
    if (run.smsDeparted) return;
    const visit = this.visit(run, ctx);
    if (!visit || visit.status !== 'booked') return;
    if (visit.slotStart !== null && visit.slotStart - now > SMS_DEPART_WINDOW_MS) return;
    run.smsDeparted = true;
    this.sms(ctx, '1');
  }

  private pingIfDue(run: TripRun, now: number, ctx: SimContext): void {
    if (!run.drive) return;
    const sinceLast = run.lastPingAt === null ? Number.POSITIVE_INFINITY : now - run.lastPingAt;
    const geofencePingM = ctx.world.site.arrivalRadiusM - GEOFENCE_PING_MARGIN_M;
    const atGeofence = remainingM(run.route, run.drive) <= geofencePingM && sinceLast >= MIN_PING_INTERVAL_MS;
    if (atGeofence || (now >= run.nextPingAt && ctx.pings.take())) this.ping(run, now, ctx);
  }

  private ping(run: TripRun, now: number, ctx: SimContext): void {
    if (!run.drive || run.visitId === null || run.lastPingAt === now) return;
    const visitId = run.visitId;
    const pos = positionOf(run.route, run.drive);
    const noise = () => run.gpsRng.normal(0, GPS_NOISE_M);
    const input = {
      lat: pos.lat + noise() / METERS_PER_DEG_LAT,
      lon: pos.lon + noise() / (METERS_PER_DEG_LAT * Math.cos((pos.lat * Math.PI) / 180)),
      speedKmh: Math.round(run.drive.speedMs * 3.6),
      accuracyM: Math.round(run.gpsRng.uniform(5, 15)),
    };
    run.lastPingAt = now;
    run.nextPingAt = now + PING_PERIOD_MS;
    attempt(ctx, 'gps ping', () => ctx.services.driver.location(visitId, input, SIM_ACTOR));
  }

  private answerNotifications(run: TripRun, now: number, ctx: SimContext): void {
    if (run.replies.length === 0) return;
    const due = run.replies.filter((r) => r.at <= now);
    run.replies = run.replies.filter((r) => r.at > now);
    for (const { notification } of due) this.answer(run, notification, now, ctx);
  }

  private answer(run: TripRun, n: DriverNotificationDTO, now: number, ctx: SimContext): void {
    const visit = this.visit(run, ctx);
    if (!visit || !isPreGateStatus(visit.status)) return;
    switch (n.kind) {
      case 'offer_earlier': {
        const { decisionId, expiresAt, toSlotStart } = n.params;
        if (typeof decisionId !== 'string' || (typeof expiresAt === 'number' && expiresAt <= now)) return;
        // Окно вот-вот закончится — водитель не успевает, предложение просто истечёт.
        const slotMs = ctx.services.settings.get().slotMinutes * MINUTE;
        if (typeof toSlotStart === 'number' && toSlotStart + slotMs <= now + OFFER_MIN_REMAINING_MS) return;
        // Окно, в котором жюри ещё может записаться, водитель симулятора не забирает до последнего места.
        const roomy = typeof toSlotStart !== 'number' || this.leavesLiveHeadroom(toSlotStart, now, ctx);
        const accept = (run.behavior.offerAnswers[run.offersAnswered] ?? true) && roomy;
        run.offersAnswered += 1;
        attempt(ctx, 'offer answer', () =>
          ctx.services.driver.offerRespond(visit.id, decisionId, accept, SIM_ACTOR),
        );
        return;
      }
      case 'stop_check': {
        const broken = run.phase === 'broken' && run.breakdown?.reportedAt === null;
        const answer = broken ? 'breakdown' : run.drive?.speedMs === 0 ? 'resting' : 'driving';
        attempt(ctx, 'stop check answer', () => ctx.services.driver.stopCheck(visit.id, answer, SIM_ACTOR));
        return;
      }
      case 'confirm_request':
        if (run.behavior.confirmsRequest)
          attempt(ctx, 'confirm', () => ctx.services.driver.confirm(visit.id, SIM_ACTOR));
        return;
      default:
        return;
    }
  }

  private visit(run: TripRun, ctx: SimContext): VisitRow | null {
    return run.visitId === null ? null : ctx.services.visits.find(run.visitId);
  }

  private sms(ctx: SimContext, text: string): void {
    attempt(ctx, `sms "${text}"`, () => ctx.services.smsCommands.inbound(this.truck.phone, text));
  }
}
