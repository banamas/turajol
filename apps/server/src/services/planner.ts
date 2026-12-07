/**
 * ИИ-планировщик как сервис: собирает состояние завода, вызывает чистую функцию domain/replan
 * и проводит её решения по режиму автономности (settings.aiMode):
 *   apply   — применить сразу и объяснить водителю;
 *   suggest — положить диспетчеру на утверждение (без дублей, устаревшие — expired);
 *   offer   — предложить водителю «заехать раньше» на offerResponseMin минут.
 * Запуски: раз в минуту по часам (задача Ticker), сразу после действий водителя
 * и при заметных событиях (машина въехала/уехала — освободилось место у весов).
 */
import type { AiDecisionDTO, AiDecisionKind, ErrorCode, VisitDTO, VisitStatus } from '@tz/shared';
import { DAY, MINUTE, startOfLocalDay } from '@tz/shared';
import { AppError, conflict } from '../core/errors';
import { aiDecisionsRepo, driversRepo, visitsRepo } from '../db/repos';
import type { AiDecisionRow, DriverRow, VisitRow } from '../db/types';
import { FairnessError, isCallExpiry, replan, type PlannerChange, type PlannerInput, type PlannerVisit } from '../domain/replan';
import { bookableCapacity, buildSlotGrid, slotCapacity } from '../domain/slots';
import type { BookingService } from './booking';
import { AI_ACTOR, SYSTEM_ACTOR, decisionBy, humanWindowMs, type Actor, type ServiceContext } from './context';
import { OPEN_DECISION_STATUSES, type DecisionLog } from './decisions';
import type { NotificationService } from './notifications';
import type { PlanActions, PlanChangeInput } from './plan-actions';
import { lastDriverActions } from './queries';
import type { SettingsService } from './settings';
import type { StockService } from './stock';
import type { TrackingService } from './tracking';
import type { VisitStore } from './visit-store';

const PRE_GATE: readonly VisitStatus[] = ['booked', 'en_route', 'arrived', 'called'];
const ON_SITE_AT_BRIDGE: readonly VisitStatus[] = ['at_gate', 'weigh_in', 'processing', 'weigh_out', 'hold'];
/** Отменённые и неявки окно не занимают; завершённые — занимают (окно уже отработано). */
const FREES_SLOT: readonly VisitStatus[] = ['cancelled', 'no_show'];
/** Пока визит в этих статусах, предложение «заехать раньше» ему ещё имеет смысл. */
const OFFER_STATUSES: readonly VisitStatus[] = ['booked', 'en_route', 'arrived'];
/** Статусы, после перехода в которые стоит сразу пересчитать план (освободилось место, изменилась очередь). */
const REPLAN_TRIGGERS: readonly VisitStatus[] = ['arrived', 'at_gate', 'weigh_in', 'processing', 'completed', 'cancelled', 'no_show'];

export interface PlannerOptions {
  /** Пересчитывать план сразу после событий (в тестах выключено — для детерминизма). */
  readonly reactive: boolean;
  /** Весовые завода (id), по которым считается очередь у весов. */
  readonly bridgeIds: () => readonly string[];
}

export class PlannerService {
  private running = false;
  private scheduled = false;

  constructor(
    private readonly ctx: ServiceContext,
    private readonly settings: SettingsService,
    private readonly visits: VisitStore,
    private readonly stock: StockService,
    private readonly tracking: TrackingService,
    private readonly booking: BookingService,
    private readonly actions: PlanActions,
    private readonly decisions: DecisionLog,
    private readonly notifications: NotificationService,
    private readonly options: PlannerOptions,
  ) {
    ctx.bus.on('visit.changed', (e) => {
      if (e.prevStatus === e.status) return;
      // Ушла со стоянки (КПП, отмена, неявка) — открытое «заехать раньше» закрываем (вызов делает это сам).
      if (!OFFER_STATUSES.includes(e.status)) this.closeOffers(e.visitId);
      if (REPLAN_TRIGGERS.includes(e.status)) this.requestReplan();
    });
    // Диспетчер снял паузу автовызова или сменил режим ИИ — пересчитать сразу, а не через минуту.
    ctx.bus.on('settings.changed', () => this.requestReplan());
  }

  private closeOffers(visitId: string): void {
    try {
      const visit = this.visits.find(visitId);
      if (visit) this.actions.closeOffers(visit);
    } catch (err) {
      this.ctx.log.error({ err, visitId }, 'closing offers failed');
    }
  }

  /** Фоновая задача (раз в минуту виртуального времени). */
  tick(now: number): void {
    this.expireOffers(now);
    this.tracking.refresh(now);
    this.tracking.checkStops(now);
    this.runOnce();
  }

  /** Отложенный пересчёт «как можно скорее» — схлопывает серию событий в один прогон. */
  requestReplan(): void {
    if (!this.options.reactive || this.running || this.scheduled) return;
    this.scheduled = true;
    setImmediate(() => {
      this.scheduled = false;
      try {
        this.runOnce();
      } catch (err) {
        this.ctx.log.error({ err }, 'reactive replan failed');
      }
    });
  }

  /** Один прогон планировщика. Возвращает решения, созданные в этом прогоне. */
  runOnce(): AiDecisionRow[] {
    if (this.running) return [];
    this.running = true;
    try {
      const input = this.buildInput();
      let changes: PlannerChange[];
      try {
        changes = replan(input, this.ctx.params);
      } catch (err) {
        // Нарушение справедливости — ошибка в коде планировщика: план не трогаем, разбираемся по логу.
        if (err instanceof FairnessError) {
          this.ctx.log.error({ violations: err.violations }, 'planner produced an unfair plan, skipped');
          return [];
        }
        throw err;
      }
      const created: AiDecisionRow[] = [];
      for (const change of changes) {
        try {
          const row = this.handle(change);
          if (row) created.push(row);
        } catch (err) {
          this.ctx.log.error({ err, change }, 'planner change failed');
        }
      }
      this.expireStaleSuggestions(changes);
      return created;
    } finally {
      this.running = false;
    }
  }

  /**
   * Решение для визита из прогона (ответ на «Опаздываю» / «Устранил поломку»). Повторный прогон
   * не дублирует подсказку диспетчеру — тогда отвечаем уже открытой: перенос ждёт утверждения.
   */
  replanFor(visitId: string): AiDecisionDTO | null {
    const created = this.runOnce().filter((d) => d.visitId === visitId);
    const row = created[created.length - 1] ?? this.decisions.openFor(visitId).find(isPendingSelfMove);
    return row ? this.decisions.dto(row) : null;
  }

  // ───────────────────────────── Решения диспетчера ─────────────────────────────

  /**
   * Диспетчер утверждает предложение ИИ. «Раньше» для машины, ещё не доехавшей до стоянки,
   * без согласия водителя не применяем (F1): утверждение превращается в предложение водителю.
   */
  applyDecision(id: string, actor: Actor): AiDecisionDTO {
    const decision = this.decisions.get(id);
    if (decision.status !== 'suggested') throw conflict('Only suggested decisions can be applied', { status: decision.status });
    try {
      const row = this.ctx.uow.run(() => {
        const visit = this.visits.get(decision.visitId);
        if (needsDriverConsent(decision, visit)) return this.forwardOffer(decision, visit, actor);
        if (changesSlot(decision)) this.requireSeat(decision.toSlotStart, visit);
        this.actions.apply(changeOf(decision), decision.id, actor);
        return this.decisions.setStatus(id, 'applied', decisionBy(actor));
      });
      return this.decisions.dto(row);
    } catch (err) {
      // Визит или окно изменились с момента предложения — решение устарело, диспетчер увидит это в журнале.
      if (err instanceof AppError && STALE_DECISION_CODES.includes(err.code)) {
        this.decisions.setStatus(id, 'expired');
      }
      throw err;
    }
  }

  rejectDecision(id: string, actor: Actor): AiDecisionDTO {
    const decision = this.decisions.get(id);
    if (!OPEN_DECISION_STATUSES.includes(decision.status)) {
      throw conflict('Only open decisions can be rejected', { status: decision.status });
    }
    return this.decisions.dto(this.decisions.setStatus(id, 'rejected', decisionBy(actor)));
  }

  revertDecision(id: string, actor: Actor): AiDecisionDTO {
    const decision = this.decisions.get(id);
    if (decision.status !== 'applied') throw conflict('Only applied decisions can be reverted', { status: decision.status });
    const row = this.ctx.uow.run(() => {
      // Прежнее место могли занять (машина из ожидания, новая запись) — без места не возвращаем.
      if (changesSlot(decision)) this.requireSeat(decision.fromSlotStart, this.visits.get(decision.visitId));
      this.actions.revert(decision, actor);
      return this.decisions.setStatus(id, 'reverted', decisionBy(actor));
    });
    return this.decisions.dto(row);
  }

  /** Диспетчер вызывает машину на КПП сам. */
  call(visitId: string, actor: Actor): VisitRow {
    return this.ctx.uow.run(() => {
      const visit = this.visits.get(visitId);
      if (visit.status !== 'arrived') throw conflict('Only a truck waiting at the parking can be called', { status: visit.status });
      const decision = this.decisions.record({
        kind: 'call',
        status: 'applied',
        visitId,
        fromSlotStart: visit.slotStart,
        toSlotStart: visit.slotStart,
        reason: 'manual',
        params: {},
        by: decisionBy(actor),
      });
      return this.actions.call(visitId, 'manual', actor, decision.id);
    });
  }

  /**
   * Диспетчер отзывает вызов (вызвали не ту машину, на КПП затор): машина снова ждёт на стоянке
   * на своём месте в очереди, водитель получает «ждите». ИИ сразу её обратно не зовёт (см. callNext).
   */
  recall(visitId: string, actor: Actor): VisitRow {
    return this.ctx.uow.run(() => {
      const visit = this.visits.get(visitId);
      if (visit.status !== 'called') throw conflict('Only a called truck can be returned to the parking', { status: visit.status });
      const row = this.visits.transition(visitId, 'arrived', {}, { actor, cause: 'recall', data: { calledAt: visit.calledAt, recall: true } });
      this.notifications.notify(visit.driverId, visitId, 'call_cancelled', {});
      return row;
    });
  }

  /** Ответ водителя на «можно раньше». Согласие — только если место ещё свободно. */
  respondOffer(visitId: string, decisionId: string, accept: boolean, actor: Actor): { visit: VisitDTO; decision: AiDecisionDTO } {
    const decision = this.decisions.get(decisionId);
    if (decision.visitId !== visitId || decision.kind !== 'offer_earlier') throw new AppError('not_found', 'Offer not found');
    if (decision.status !== 'offered' || (decision.expiresAt !== null && decision.expiresAt <= this.ctx.clock.now())) {
      throw conflict('Offer is no longer valid', { status: decision.status });
    }
    const row = this.ctx.uow.run(() => {
      this.visits.note(visitId, accept ? 'offer_accepted' : 'offer_declined', { actor, cause: 'offer', data: { decisionId } });
      const visit = this.visits.get(visitId);
      // Ответ дан (в приложении или SMS) — предложение больше не ждёт водителя и не считается новым.
      this.notifications.markDecisionsRead(visit.driverId, 'offer_earlier', [decisionId]);
      if (!accept) return this.decisions.setStatus(decisionId, 'declined');
      if (decision.toSlotStart !== null) this.booking.requireBookableWindow(decision.toSlotStart, visit, false);
      this.actions.apply({ ...changeOf(decision), fromSlotStart: visit.slotStart }, decisionId, actor);
      return this.decisions.setStatus(decisionId, 'applied');
    });
    return { visit: this.visits.dto(visitId), decision: this.decisions.dto(row) };
  }

  /** Водитель не ответил на предложение вовремя. */
  expireOffers(now: number): void {
    for (const offer of aiDecisionsRepo.listExpiredOffers(this.ctx.db, now)) {
      this.ctx.uow.run(() => {
        this.decisions.setStatus(offer.id, 'expired');
        const visit = this.visits.find(offer.visitId);
        if (visit) {
          this.notifications.notify(visit.driverId, visit.id, 'offer_expired', {
            decisionId: offer.id,
            toSlotStart: offer.toSlotStart,
          });
        }
      });
    }
  }

  // ───────────────────────────── Проведение решений ─────────────────────────────

  private handle(change: PlannerChange): AiDecisionRow | null {
    if (isCallExpiry(change)) {
      this.actions.expireCall(change.visitId, SYSTEM_ACTOR);
      return null;
    }
    switch (change.applyMode) {
      case 'apply':
        return this.ctx.uow.run(() => {
          const row = this.decisions.record({ ...decisionFields(change), status: 'applied', by: 'ai' });
          this.actions.apply(change, row.id, AI_ACTOR);
          return row;
        });
      case 'suggest':
        return this.suggest(change);
      case 'offer':
        return this.offer(change);
    }
  }

  private suggest(change: PlannerChange): AiDecisionRow | null {
    const open = this.decisions.openFor(change.visitId).filter((d) => d.kind === change.kind && d.status === 'suggested');
    if (open.some((d) => d.toSlotStart === change.toSlotStart && d.reason === change.reason)) return null;
    return this.ctx.uow.run(() => {
      for (const stale of open) this.decisions.setStatus(stale.id, 'expired');
      return this.decisions.record({ ...decisionFields(change), status: 'suggested', by: 'ai' });
    });
  }

  /** Добавка к окну вызова для живого водителя (0 для машин симулятора и в проде). */
  private callGraceMs(simulated: boolean): number {
    const base = this.settings.get().callExpiryMin * MINUTE;
    return humanWindowMs(this.ctx, base, !simulated) - base;
  }

  private offer(change: PlannerChange): AiDecisionRow | null {
    const toSlotStart = change.toSlotStart;
    if (toSlotStart === null || this.hasOpenOffer(change.visitId)) return null;
    return this.ctx.uow.run(() => {
      const visit = this.visits.get(change.visitId);
      const expiresAt = this.offerExpiresAt(visit);
      const row = this.decisions.record({ ...decisionFields(change), status: 'offered', by: 'ai', expiresAt });
      this.notifyOffer(visit, row, toSlotStart, expiresAt);
      return row;
    });
  }

  /** Утверждённое диспетчером «раньше» уходит водителю предложением — окно меняет только его согласие. */
  private forwardOffer(decision: AiDecisionRow, visit: VisitRow, actor: Actor): AiDecisionRow {
    if (visit.slotStart !== decision.fromSlotStart) {
      throw conflict('Decision is stale: the visit has changed since it was proposed', {
        visitId: visit.id,
        slotStart: visit.slotStart,
        expected: decision.fromSlotStart,
      });
    }
    const toSlotStart = decision.toSlotStart;
    if (toSlotStart === null) throw new AppError('internal', 'Offer without a target window', { decisionId: decision.id });
    if (this.hasOpenOffer(visit.id)) throw conflict('The driver already has an open offer', { visitId: visit.id });
    this.requireSeat(toSlotStart, visit);
    const expiresAt = this.offerExpiresAt(visit);
    const row = this.decisions.markOffered(decision.id, expiresAt, decisionBy(actor));
    this.notifyOffer(visit, row, toSlotStart, expiresAt);
    return row;
  }

  private hasOpenOffer(visitId: string): boolean {
    return this.decisions.openFor(visitId).some((d) => d.status === 'offered');
  }

  /** Срок ответа на «можно раньше»: живому водителю — не меньше реального минимума. */
  private offerExpiresAt(visit: VisitRow): number {
    const window = humanWindowMs(this.ctx, this.ctx.params.fairness.offerResponseMin * MINUTE, !visit.simulated);
    return this.ctx.clock.now() + window;
  }

  private notifyOffer(visit: VisitRow, row: AiDecisionRow, toSlotStart: number, expiresAt: number): void {
    this.notifications.notify(visit.driverId, visit.id, 'offer_earlier', {
      decisionId: row.id,
      fromSlotStart: row.fromSlotStart,
      toSlotStart,
      expiresAt,
    });
  }

  /**
   * Свободное место в окне, куда диспетчер ставит машину (утверждение, отмена решения): между
   * предложением и кликом окно могли заполнить. Диспетчеру доступен резерв — как при ручном переносе.
   */
  private requireSeat(slotStart: number | null, visit: VisitRow): void {
    if (slotStart === null || slotStart === visit.slotStart) return;
    this.booking.requireBookableWindow(slotStart, visit, true);
  }

  /** Предложения диспетчеру, которые планировщик больше не делает, устарели. */
  private expireStaleSuggestions(changes: readonly PlannerChange[]): void {
    const current = new Set(changes.map((c) => `${c.visitId}:${c.kind}`));
    const since = startOfLocalDay(this.ctx.clock.now(), this.settings.get().utcOffsetMin);
    for (const d of aiDecisionsRepo.list(this.ctx.db, { statuses: ['suggested'], since })) {
      if (!current.has(`${d.visitId}:${d.kind}`)) this.decisions.setStatus(d.id, 'expired');
    }
  }

  // ───────────────────────────── Вход планировщика ─────────────────────────────

  private buildInput(): PlannerInput {
    const now = this.ctx.clock.now();
    const settings = this.settings.get();
    const dayStart = startOfLocalDay(now, settings.utcOffsetMin);
    // Сегодня и завтра: запись на завтрашнее утро, о задержке которой честно предупредили
    // с вечера, переносится на завтрашнее окно, а не уходит в режим ожидания (F2).
    const grid = [...buildSlotGrid(dayStart, settings), ...buildSlotGrid(dayStart + DAY, settings)];
    const active = visitsRepo.listActive(this.ctx.db);
    const preGate = active.filter((v) => PRE_GATE.includes(v.status));

    const gridEnd = grid[grid.length - 1]?.end ?? dayStart;
    const used = visitsRepo.countBySlot(this.ctx.db, dayStart, gridEnd, FREES_SLOT);
    const cap = slotCapacity(settings, this.ctx.params.slots);
    const slots = grid.map((w) => ({
      start: w.start,
      end: w.end,
      bookable: bookableCapacity(cap, w.start, now, this.ctx.params.slots),
      capacity: cap.total,
      used: used.get(w.start) ?? 0,
    }));

    const bridges = this.options.bridgeIds();
    const weighbridgeQueues = bridges.map(
      (id) => active.filter((v) => v.weighbridgeId === id && ON_SITE_AT_BRIDGE.includes(v.status)).length,
    );

    return {
      now,
      settings,
      slots,
      visits: this.plannerVisits(preGate, dayStart),
      weighbridgeQueues,
      manualOrder: this.visits.manual.ids(),
    };
  }

  private plannerVisits(rows: readonly VisitRow[], since: number): PlannerVisit[] {
    const ids = rows.map((v) => v.id);
    const actions = lastDriverActions(this.ctx.db, ids);
    const drivers = new Map(driversRepo.listByIds(this.ctx.db, rows.map((v) => v.driverId)).map((d) => [d.id, d]));
    const offers = aiDecisionsRepo.list(this.ctx.db, { kinds: ['offer_earlier'], since, limit: 1000 });
    // Переносы «позже», которые уже в силе (новые сверху): сразу после них «раньше» в пути не предлагаем.
    const movedLater = aiDecisionsRepo.list(this.ctx.db, { kinds: ['move_later'], statuses: ['applied'], since, limit: 1000 });
    const urgency = this.stock.urgencyMap();
    return rows.map((v) => {
      const visitOffers = offers.filter((o) => o.visitId === v.id);
      const movedLaterAt = movedLater
        .filter((m) => m.visitId === v.id)
        .reduce<number | null>((acc, m) => maxOf([acc, m.resolvedAt ?? m.at]), null);
      const open = visitOffers.find((o) => o.status === 'offered');
      // Пауза между предложениями — только после отправленных водителю (у них есть срок ответа).
      // Подсказка диспетчеру повторяется каждый прогон, иначе она истекала бы на следующем же.
      const lastOffer = visitOffers
        .filter((o) => o.expiresAt !== null)
        .reduce<number | null>((acc, o) => (acc === null || o.at > acc ? o.at : acc), null);
      return {
        id: v.id,
        status: v.status,
        slotStart: v.slotStart,
        slotEnd: v.slotEnd,
        standby: v.standby,
        etaSource: v.etaSource,
        etaAt: v.etaAt,
        etaP90At: v.etaP90At,
        pLate: v.etaPLate,
        lateStreak: v.etaState?.lateStreak ?? 0,
        lastSignalAt: maxOf([v.etaState?.lastPingAt ?? null, v.departedAt, v.confirmedAt, actions.get(v.id) ?? null]),
        delayReportedMin: v.delayReportedMin,
        earlyReport: v.earlyReport,
        breakdownAt: v.breakdownAt,
        autoMoves: v.autoMoves,
        arrivedAt: v.arrivedAt,
        // Домен считает истечение вызова от calledAt + callExpiryMin; живому водителю даём
        // не меньше реального минимума (humanWindowMs) — сдвигаем точку отсчёта на разницу.
        calledAt: v.calledAt === null ? null : v.calledAt + this.callGraceMs(v.simulated),
        callCount: v.callCount,
        materialUrgency: urgency.get(v.materialId) ?? 0,
        reliability: reliabilityOf(drivers.get(v.driverId) ?? null),
        priorityReasons: v.priorityReasons,
        openOfferSlotStart: open?.toSlotStart ?? null,
        lastOfferAt: lastOffer,
        movedLaterAt,
      };
    });
  }
}

/** Решение устарело: визит или окно изменились после предложения, окно заполнено или уже прошло. */
const STALE_DECISION_CODES: readonly ErrorCode[] = ['conflict', 'invalid_transition', 'slot_full', 'validation'];

/** Решение меняет окно визита (повышение приоритета из-за сырья и вызов окно не трогают). */
function changesSlot(d: AiDecisionRow): boolean {
  const slotKinds: readonly AiDecisionKind[] = ['move_later', 'offer_earlier', 'release'];
  return slotKinds.includes(d.kind) || (d.kind === 'priority' && d.reason === 'breakdown_resolved');
}

/** Открытая подсказка диспетчеру о новом окне самого визита (перенос, освобождение, окно после ремонта). */
function isPendingSelfMove(d: AiDecisionRow): boolean {
  return d.status === 'suggested' && changesSlot(d) && d.kind !== 'offer_earlier';
}

/** «Раньше» машине, которая ещё не на стоянке завода, — только предложение водителю (F1). */
function needsDriverConsent(decision: AiDecisionRow, visit: VisitRow): boolean {
  return decision.kind === 'offer_earlier' && (visit.status === 'booked' || visit.status === 'en_route');
}

/** Вероятность явки водителя: Beta(8, 2) априори, обновлённая его рейсами (research 2.5). */
function reliabilityOf(driver: DriverRow | null): number {
  if (!driver) return 0.8;
  return (driver.onTimeTrips + 8) / (driver.trips + driver.noShows30d + 10);
}

function maxOf(values: readonly (number | null)[]): number | null {
  return values.reduce<number | null>((acc, x) => (x === null ? acc : acc === null || x > acc ? x : acc), null);
}

function decisionFields(change: PlannerChange) {
  return {
    kind: change.kind,
    visitId: change.visitId,
    fromSlotStart: change.fromSlotStart,
    toSlotStart: change.toSlotStart,
    reason: change.reason,
    params: change.params,
  };
}

function changeOf(d: AiDecisionRow): PlanChangeInput {
  return {
    kind: d.kind,
    visitId: d.visitId,
    fromSlotStart: d.fromSlotStart,
    toSlotStart: d.toSlotStart,
    reason: d.reason,
    params: d.params,
  };
}
