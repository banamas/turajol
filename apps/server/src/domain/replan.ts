/**
 * ИИ-планировщик (research 2.4–2.5): по текущему состоянию визитов предлагает изменения плана
 * с объяснимыми причинами. Чистая функция: ничего не применяет сама — сервис записывает решения
 * в журнал ai_decisions и применяет те, у которых applyMode = 'apply'.
 *
 * Гарантии справедливости:
 *  F1 — никто, кроме самого опаздывающего (поломка, неявка, приезд после льготы), не сдвигается
 *       позже. «Раньше» без согласия двигаем только машины, уже стоящие на стоянке завода;
 *       остальным это лишь предложение (offer), которое водитель принимает сам;
 *  F2 — предупредивший заранее первым занимает места в новом окне (и может взять резерв);
 *  F3 — приехавший позже конца окна + льготы переходит в режим ожидания и обслуживается в просветы;
 *  F4 — ждущий дольше agingMin обслуживается в ближайший просвет независимо от π.
 * Перед возвратом план проверяется assertFair — нарушение F1 означает ошибку в коде и бросает исключение.
 *
 * Режимы автономности (settings.aiMode):
 *  | изменение                                   | suggest | auto_safe | auto    | off     |
 *  | перенос/освобождение окна самого виновника  | suggest | apply*    | apply*  | —       |
 *  | заполнение просвета машиной в ожидании (F3) | suggest | apply     | apply   | —       |
 *  | «заехать раньше» (уже на стоянке / в пути)  | suggest | suggest   | offer   | —       |
 *  | вызов на КПП                                | suggest | apply**   | apply** | —       |
 *  | повышение приоритета (дефицит сырья)        | suggest | apply     | apply   | —       |
 *  | неявка                                      | suggest | apply     | apply   | suggest |
 *  | истечение вызова (таймер, не решение)       | apply   | apply     | apply   | apply   |
 *  * после maxAutoMoves автоматических переносов — только suggest;
 *  ** после maxCallAttempts истёкших вызовов — только suggest.
 * Вызов и «заехать раньше» одной машине в одном прогоне не совмещаются — вызов важнее.
 * После переноса «позже» машине в пути earlierAfterMoveMin минут не предлагаем «раньше»: водитель
 * только что сказал «опаздываю» (или так решил прогноз) — тут же звать его обратно значит на его
 * глазах противоречить самому себе. Доехавшей до стоянки — можно: она уже здесь, это факт.
 * В режиме off ИИ не меняет план: остаются учёт таймеров и подсказка о неявке (её решает диспетчер).
 *
 * Как сервису применять изменения:
 *  - move_later: окно → toSlotStart; toSlotStart = null — свободных окон нет, визит в режим ожидания
 *    (standby = true); autoMoves += 1 при apply; etaState.lateStreak = 0;
 *  - release: окно освобождается (slotStart = slotEnd = null); reason 'standby' — режим ожидания (F3),
 *    reason 'breakdown' — приоритет 'breakdown' в priorityReasons до params.priorityUntil;
 *  - offer_earlier: apply — окно → toSlotStart; offer — предложение водителю на offerResponseMin минут;
 *  - priority: reason 'breakdown_resolved' — новое окно toSlotStart; 'material_urgent' — только приоритет;
 *  - call: reason 'call_expired' — вызов истёк, визит обратно в arrived (см. isCallExpiry); иначе — вызвать;
 *  - no_show: визит → no_show, окно освобождается.
 * После устранения поломки (или когда машина всё же доехала до стоянки) сервис обнуляет breakdownAt,
 * оставляя 'breakdown' в priorityReasons, — планировщик сам подберёт новое окно с приоритетом.
 * Окна в input.slots — горизонт планирования (сервис даёт сегодня и завтра); визиты с окном
 * за горизонтом не переносятся.
 */
import type { AiDecisionKind, AiMode, EtaSource, Params, ReasonCode, VisitStatus } from '@tz/shared';
import { MINUTE } from '@tz/shared';
import { p80FromWindow } from './eta';
import { DEFAULT_PARAMS, type DomainParams } from './params';

export type ApplyMode = 'apply' | 'suggest' | 'offer';

export interface PlannerSettings {
  readonly aiMode: AiMode;
  readonly maxAutoMoves: number;
  readonly graceMin: number;
  readonly callExpiryMin: number;
  /** За сколько минут до начала окна машину со стоянки вызывают на КПП (настройка диспетчера). */
  readonly callAheadMin: number;
  /** Порог P(опоздания) для переноса по прогнозу (гистерезис lateStreak считается по нему же). */
  readonly pLateThreshold: number;
  /** Диспетчер приостановил автовызов на КПП: ИИ никого не вызывает (и не предлагает вызвать). */
  readonly callsPaused?: boolean;
}

export interface PlannerSlot {
  readonly start: number;
  readonly end: number;
  /** Сколько машин окно принимает для обычной записи сейчас (с учётом резерва). */
  readonly bookable: number;
  /** Физический предел окна (с резервом) — для приоритетных: F2 и после поломки. */
  readonly capacity: number;
  /** Сколько визитов уже заняли окно (все, кроме отменённых и неявок, включая завершённые). */
  readonly used: number;
}

export interface PlannerVisit {
  readonly id: string;
  readonly status: VisitStatus;
  readonly slotStart: number | null;
  readonly slotEnd: number | null;
  readonly standby: boolean;
  readonly etaSource: EtaSource;
  readonly etaAt: number | null;
  readonly etaP90At: number | null;
  readonly pLate: number | null;
  /** etaState.lateStreak — сколько оценок подряд P(опоздания) выше порога. */
  readonly lateStreak: number;
  /** Последний признак жизни: GPS-пинг или действие водителя (кнопка, SMS). */
  readonly lastSignalAt: number | null;
  readonly delayReportedMin: number | null;
  readonly earlyReport: boolean;
  readonly breakdownAt: number | null;
  readonly autoMoves: number;
  readonly arrivedAt: number | null;
  readonly calledAt: number | null;
  readonly callCount: number;
  /** Срочность материала 0..1 (stock.ts). */
  readonly materialUrgency: number;
  /** Надёжность водителя 0..1 (вероятность явки) — при равенстве предложение получает надёжный. */
  readonly reliability: number;
  readonly priorityReasons: readonly ReasonCode[];
  /** Открытое предложение «заехать раньше» (ждёт ответа водителя) — на какое окно. */
  readonly openOfferSlotStart: number | null;
  readonly lastOfferAt: number | null;
  /** Когда визит в последний раз перенесли позже (его опоздание); null — не переносили. */
  readonly movedLaterAt: number | null;
}

export interface PlannerInput {
  readonly now: number;
  readonly settings: PlannerSettings;
  readonly slots: readonly PlannerSlot[];
  readonly visits: readonly PlannerVisit[];
  /** По каждой весовой: машин на платформе + ожидающих у неё (после КПП). */
  readonly weighbridgeQueues: readonly number[];
  /** Ручной порядок очереди от диспетчера (id сверху вниз): их вызываем первыми и в этом порядке. */
  readonly manualOrder?: readonly string[];
}

export interface PlannerChange {
  readonly kind: AiDecisionKind;
  readonly visitId: string;
  readonly fromSlotStart: number | null;
  readonly toSlotStart: number | null;
  readonly reason: ReasonCode;
  readonly params: Params;
  readonly applyMode: ApplyMode;
}

/** Вызов истёк — не новое решение, а возврат визита в arrived. */
export function isCallExpiry(c: PlannerChange): boolean {
  return c.kind === 'call' && c.reason === 'call_expired';
}

// ───────────────────────────── Политика режимов ─────────────────────────────

type ChangeClass =
  'self_move' | 'standby_fill' | 'earlier_offer' | 'call' | 'urgency' | 'no_show' | 'call_expiry';

const MODE_POLICY: Readonly<Record<ChangeClass, Readonly<Record<AiMode, ApplyMode | null>>>> = {
  self_move: { suggest: 'suggest', auto_safe: 'apply', auto: 'apply', off: null },
  standby_fill: { suggest: 'suggest', auto_safe: 'apply', auto: 'apply', off: null },
  earlier_offer: { suggest: 'suggest', auto_safe: 'suggest', auto: 'offer', off: null },
  call: { suggest: 'suggest', auto_safe: 'apply', auto: 'apply', off: null },
  urgency: { suggest: 'suggest', auto_safe: 'apply', auto: 'apply', off: null },
  no_show: { suggest: 'suggest', auto_safe: 'apply', auto: 'apply', off: 'suggest' },
  call_expiry: { suggest: 'apply', auto_safe: 'apply', auto: 'apply', off: 'apply' },
};

/** Исчерпан лимит автоматики — решение переходит к диспетчеру. */
function modeFor(cls: ChangeClass, mode: AiMode, limitReached = false): ApplyMode | null {
  const m = MODE_POLICY[cls][mode];
  return m === 'apply' && limitReached ? 'suggest' : m;
}

// ───────────────────────────── Рабочий черновик плана ─────────────────────────────

interface Draft {
  readonly input: PlannerInput;
  readonly p: DomainParams;
  readonly now: number;
  readonly graceMs: number;
  /** Окна по возрастанию начала. */
  readonly slots: readonly PlannerSlot[];
  readonly used: Map<number, number>;
  /** Окно визита с учётом уже применённых (apply) изменений этого прогона. */
  readonly slotOf: Map<string, number | null>;
  /** Визиты, чьё окно уже затронуто в этом прогоне, — по одному изменению окна за прогон. */
  readonly touched: Set<string>;
  readonly expiredCalls: Set<string>;
  readonly changes: PlannerChange[];
}

function createDraft(input: PlannerInput, p: DomainParams): Draft {
  const slots = [...input.slots].sort((a, b) => a.start - b.start);
  return {
    input,
    p,
    now: input.now,
    graceMs: input.settings.graceMin * MINUTE,
    slots,
    used: new Map(slots.map((s) => [s.start, s.used])),
    slotOf: new Map(input.visits.map((v) => [v.id, v.slotStart])),
    touched: new Set(),
    expiredCalls: new Set(),
    changes: [],
  };
}

function freeIn(d: Draft, slot: PlannerSlot, priority: boolean): number {
  return (priority ? slot.capacity : slot.bookable) - (d.used.get(slot.start) ?? 0);
}

function adjustUsed(d: Draft, slotStart: number | null, delta: number): void {
  if (slotStart === null || !d.used.has(slotStart)) return;
  d.used.set(slotStart, d.used.get(slotStart)! + delta);
}

/**
 * Записать изменение и обновить черновик: целевое окно резервируется сразу (чтобы два предложения
 * не делили одно место), исходное освобождается только при немедленном применении.
 */
function propose(d: Draft, change: PlannerChange): void {
  d.changes.push(change);
  if (change.kind === 'call') return;
  if (change.toSlotStart !== change.fromSlotStart) {
    adjustUsed(d, change.toSlotStart, +1);
    if (change.applyMode === 'apply') adjustUsed(d, change.fromSlotStart, -1);
  }
  if (change.applyMode === 'apply') d.slotOf.set(change.visitId, change.toSlotStart);
  d.touched.add(change.visitId);
}

// ───────────────────────────── Признаки визита ─────────────────────────────

const PRE_ARRIVAL: readonly VisitStatus[] = ['booked', 'en_route'];
const RELIABLE_ETA: readonly EtaSource[] = ['gps', 'depart_tap'];

function isPreArrival(v: PlannerVisit): boolean {
  return PRE_ARRIVAL.includes(v.status);
}

function deadlineOf(v: PlannerVisit, graceMs: number): number | null {
  return v.slotEnd === null ? null : v.slotEnd + graceMs;
}

function isAlive(v: PlannerVisit, now: number, p: DomainParams): boolean {
  return v.lastSignalAt !== null && now - v.lastSignalAt <= p.fairness.noShowSilenceMin * MINUTE;
}

function hasBreakdownPriority(v: PlannerVisit): boolean {
  return v.priorityReasons.includes('breakdown');
}

/** Когда машина приедет с запасом: max(P80 прогноза, начало окна + сообщённое опоздание). */
function expectedArrival(v: PlannerVisit, now: number): number | null {
  const p80 = v.etaAt === null ? null : p80FromWindow(now, v.etaAt, v.etaP90At);
  const reported =
    v.delayReportedMin !== null && v.slotStart !== null ? v.slotStart + v.delayReportedMin * MINUTE : null;
  if (p80 === null) return reported;
  return reported === null ? p80 : Math.max(p80, reported);
}

type LateCause = 'reported' | 'predicted' | 'overdue';

function lateCause(v: PlannerVisit, d: Draft): LateCause | null {
  const deadline = deadlineOf(v, d.graceMs);
  if (!isPreArrival(v) || v.slotStart === null || deadline === null || v.breakdownAt !== null) return null;
  // Окно за горизонтом планирования (послезавтра): переносить пока некуда — дождёмся его дня.
  if (!d.used.has(v.slotStart)) return null;
  if (v.delayReportedMin !== null && v.slotStart + v.delayReportedMin * MINUTE > deadline) return 'reported';
  const confirmed =
    RELIABLE_ETA.includes(v.etaSource) &&
    v.lateStreak >= d.p.eta.lateStreakToConfirm &&
    v.pLate !== null &&
    v.pLate >= d.input.settings.pLateThreshold;
  if (confirmed) return 'predicted';
  if (d.now > deadline && isAlive(v, d.now, d.p)) return 'overdue';
  return null;
}

/** Есть ли у визита собственная причина оказаться позже (основание для F1). */
function mayMoveLater(v: PlannerVisit, now: number, graceMs: number, p: DomainParams): boolean {
  const deadline = deadlineOf(v, graceMs);
  return (
    v.breakdownAt !== null ||
    v.delayReportedMin !== null ||
    v.lateStreak >= p.eta.lateStreakToConfirm ||
    (deadline !== null && now > deadline) ||
    (deadline !== null && v.arrivedAt !== null && v.arrivedAt > deadline)
  );
}

function waitingMin(v: PlannerVisit, now: number): number {
  return v.arrivedAt === null ? 0 : Math.max(0, (now - v.arrivedAt) / MINUTE);
}

/** π = 1.0·ожидание + 30·U + 20·честное предупреждение − 10·молча опоздал (F2–F4). */
function standbyPriority(v: PlannerVisit, now: number, p: DomainParams): number {
  const f = p.fairness;
  const honest = v.earlyReport || hasBreakdownPriority(v);
  const lateSilent = v.standby && !v.earlyReport && v.delayReportedMin === null;
  return (
    f.piWait * waitingMin(v, now) +
    f.piUrgency * v.materialUrgency +
    f.piEarlyReport * (honest ? 1 : 0) +
    f.piLateSilent * (lateSilent ? 1 : 0)
  );
}

/** Порядок обслуживания ожидающих: сначала «состарившиеся» (F4), затем по π. */
function byServiceOrder(now: number, p: DomainParams): (a: PlannerVisit, b: PlannerVisit) => number {
  const agingMin = p.fairness.agingMin;
  return (a, b) => {
    const wa = waitingMin(a, now);
    const wb = waitingMin(b, now);
    const agedA = wa >= agingMin;
    const agedB = wb >= agingMin;
    if (agedA !== agedB) return agedA ? -1 : 1;
    if (agedA && agedB && wa !== wb) return wb - wa;
    return (
      standbyPriority(b, now, p) - standbyPriority(a, now, p) ||
      (a.arrivedAt ?? 0) - (b.arrivedAt ?? 0) ||
      a.id.localeCompare(b.id)
    );
  };
}

function offerCooldownPassed(v: PlannerVisit, d: Draft): boolean {
  return v.lastOfferAt === null || d.now - v.lastOfferAt >= d.p.fairness.offerCooldownMin * MINUTE;
}

/** Визит недавно перенесли позже — «раньше» в пути пока не предлагаем (не дёргаем водителя туда-сюда). */
function movedLaterRecently(v: PlannerVisit, d: Draft): boolean {
  return v.movedLaterAt !== null && d.now - v.movedLaterAt < d.p.fairness.earlierAfterMoveMin * MINUTE;
}

function round(x: number | null): number | null {
  return x === null ? null : Math.round(x * 1000) / 1000;
}

// ───────────────────────────── Шаги планирования ─────────────────────────────

function expireCalls(d: Draft, visits: readonly PlannerVisit[]): void {
  const expiryMs = d.input.settings.callExpiryMin * MINUTE;
  for (const v of visits) {
    if (v.status !== 'called' || v.calledAt === null || d.now - v.calledAt < expiryMs) continue;
    d.expiredCalls.add(v.id);
    d.changes.push({
      kind: 'call',
      visitId: v.id,
      fromSlotStart: v.slotStart,
      toSlotStart: v.slotStart,
      reason: 'call_expired',
      params: { calledAt: v.calledAt, callCount: v.callCount },
      applyMode: modeFor('call_expiry', d.input.settings.aiMode)!,
    });
  }
}

function releaseBreakdowns(d: Draft, visits: readonly PlannerVisit[]): void {
  const mode = modeFor('self_move', d.input.settings.aiMode);
  if (!mode) return;
  for (const v of visits) {
    if (!isPreArrival(v) || v.breakdownAt === null || v.slotStart === null || d.touched.has(v.id)) continue;
    propose(d, {
      kind: 'release',
      visitId: v.id,
      fromSlotStart: v.slotStart,
      toSlotStart: null,
      reason: 'breakdown',
      params: { breakdownAt: v.breakdownAt, priorityUntil: v.breakdownAt + d.p.fairness.breakdownPriorityMs },
      applyMode: mode,
    });
  }
}

/** F3: приехал позже конца окна + льготы — режим ожидания. */
function markStandby(d: Draft, visits: readonly PlannerVisit[]): void {
  const mode = modeFor('self_move', d.input.settings.aiMode);
  if (!mode) return;
  for (const v of visits) {
    const deadline = deadlineOf(v, d.graceMs);
    if (v.status !== 'arrived' || v.standby || deadline === null || v.arrivedAt === null) continue;
    if (v.arrivedAt <= deadline || d.touched.has(v.id)) continue;
    propose(d, {
      kind: 'release',
      visitId: v.id,
      fromSlotStart: v.slotStart,
      toSlotStart: null,
      reason: 'standby',
      params: {
        arrivedAt: v.arrivedAt,
        lateMin: Math.round((v.arrivedAt - (v.slotEnd ?? v.arrivedAt)) / MINUTE),
      },
      applyMode: mode,
    });
  }
}

/** Неявка: окно + льгота прошли, машина молчит, об опоздании не предупреждала. */
function detectNoShows(d: Draft, visits: readonly PlannerVisit[]): void {
  const mode = modeFor('no_show', d.input.settings.aiMode);
  if (!mode) return;
  for (const v of visits) {
    const deadline = deadlineOf(v, d.graceMs);
    if (!isPreArrival(v) || deadline === null || d.now <= deadline || v.breakdownAt !== null) continue;
    if (isAlive(v, d.now, d.p) || d.touched.has(v.id)) continue;
    const reportedArrival =
      v.delayReportedMin !== null && v.slotStart !== null ? v.slotStart + v.delayReportedMin * MINUTE : null;
    if (reportedArrival !== null && d.now <= reportedArrival + d.graceMs) continue;
    propose(d, {
      kind: 'no_show',
      visitId: v.id,
      fromSlotStart: v.slotStart,
      toSlotStart: null,
      reason: 'no_show',
      params: { slotEnd: v.slotEnd, lastSignalAt: v.lastSignalAt },
      applyMode: mode,
    });
  }
}

const CAUSE_RANK: Readonly<Record<LateCause, number>> = { reported: 0, predicted: 1, overdue: 2 };

/** Перенос опаздывающих. F2: честно предупредившие выбирают места первыми и могут взять резерв. */
function moveLate(d: Draft, visits: readonly PlannerVisit[]): void {
  const s = d.input.settings;
  const subjects = visits
    .filter((v) => !d.touched.has(v.id))
    .map((v) => ({ v, cause: lateCause(v, d) }))
    .filter((x): x is { v: PlannerVisit; cause: LateCause } => x.cause !== null)
    .sort(
      (a, b) =>
        Number(b.v.earlyReport) - Number(a.v.earlyReport) ||
        CAUSE_RANK[a.cause] - CAUSE_RANK[b.cause] ||
        a.v.slotStart! - b.v.slotStart! ||
        a.v.id.localeCompare(b.v.id),
    );
  for (const { v, cause } of subjects) {
    const mode = modeFor('self_move', s.aiMode, v.autoMoves >= s.maxAutoMoves);
    if (!mode) return;
    const arrival = Math.max(d.now, expectedArrival(v, d.now) ?? d.now);
    const earliestStart = arrival - d.p.fairness.moveLaterMarginMin * MINUTE;
    const target = d.slots.find(
      (slot) =>
        slot.start > v.slotStart! &&
        slot.start >= earliestStart &&
        slot.end > d.now &&
        freeIn(d, slot, v.earlyReport) > 0,
    );
    const reason: ReasonCode =
      cause === 'reported' ? (v.earlyReport ? 'early_report' : 'delay_reported') : 'late_predicted';
    propose(d, {
      kind: 'move_later',
      visitId: v.id,
      fromSlotStart: v.slotStart,
      toSlotStart: target?.start ?? null,
      reason,
      params: {
        etaAt: v.etaAt,
        pLate: round(v.pLate),
        delayMin: v.delayReportedMin,
        arrivalAt: arrival,
        earlyReport: v.earlyReport,
        standby: target === undefined,
      },
      applyMode: mode,
    });
  }
}

/** После устранения поломки — новое окно с приоритетом (можно взять резерв). */
function reslotAfterBreakdown(d: Draft, visits: readonly PlannerVisit[]): void {
  const mode = modeFor('self_move', d.input.settings.aiMode);
  if (!mode) return;
  for (const v of visits) {
    if (!isPreArrival(v) || v.slotStart !== null || v.standby || v.breakdownAt !== null) continue;
    if (!hasBreakdownPriority(v) || d.touched.has(v.id)) continue;
    const arrival = Math.max(d.now, expectedArrival(v, d.now) ?? d.now);
    const earliestStart = arrival - d.p.fairness.moveLaterMarginMin * MINUTE;
    const target = d.slots.find(
      (slot) => slot.start >= earliestStart && slot.end > d.now && freeIn(d, slot, true) > 0,
    );
    if (!target) continue;
    propose(d, {
      kind: 'priority',
      visitId: v.id,
      fromSlotStart: null,
      toSlotStart: target.start,
      reason: 'breakdown_resolved',
      params: { arrivalAt: arrival },
      applyMode: mode,
    });
  }
}

function fillReason(v: PlannerVisit, now: number, p: DomainParams): ReasonCode {
  if (waitingMin(v, now) >= p.fairness.agingMin) return 'aging';
  if (v.standby || v.slotStart === null) return 'standby';
  if (v.materialUrgency >= p.fairness.urgentU) return 'material_urgent';
  return 'slot_freed';
}

/**
 * Свободные места ближайших окон: сначала машины уже на стоянке (ожидание и ранние),
 * затем предложения тем, кто в пути и успевает (P80 прибытия не позже середины окна).
 */
function fillFreedCapacity(d: Draft, visits: readonly PlannerVisit[]): void {
  const mode = d.input.settings.aiMode;
  const horizon = d.now + d.p.fairness.fillLookaheadMin * MINUTE;
  const order = byServiceOrder(d.now, d.p);
  for (const slot of d.slots) {
    if (slot.end <= d.now || slot.start > horizon) continue;

    // Поломка в пути не мешает машине, которая всё-таки доехала до стоянки: она ждёт как все.
    const onSite = visits
      .filter((v) => v.status === 'arrived' && !d.touched.has(v.id))
      .filter((v) => v.openOfferSlotStart === null && offerCooldownPassed(v, d))
      .filter((v) => {
        // Только «раньше»: из ожидания (без окна) или из более позднего окна.
        const current = d.slotOf.get(v.id) ?? null;
        return current === null || current > slot.start;
      })
      .sort(order);
    for (const v of onSite) {
      if (freeIn(d, slot, false) <= 0) break;
      const current = d.slotOf.get(v.id) ?? null;
      const applyMode = modeFor(v.standby || current === null ? 'standby_fill' : 'earlier_offer', mode);
      if (!applyMode) continue;
      propose(d, {
        kind: 'offer_earlier',
        visitId: v.id,
        fromSlotStart: current,
        toSlotStart: slot.start,
        reason: fillReason(v, d.now, d.p),
        params: { waitingMin: Math.round(waitingMin(v, d.now)), urgency: round(v.materialUrgency) },
        applyMode,
      });
    }

    const remoteMode = modeFor('earlier_offer', mode);
    if (!remoteMode) continue;
    const latestArrival = slot.start + (slot.end - slot.start) / 2;
    const remote = visits
      .filter((v) => v.status === 'en_route' && !d.touched.has(v.id) && v.breakdownAt === null)
      .filter((v) => v.openOfferSlotStart === null && offerCooldownPassed(v, d) && v.lateStreak === 0)
      .filter((v) => !movedLaterRecently(v, d))
      .filter((v) => v.slotStart !== null && v.slotStart > slot.start && RELIABLE_ETA.includes(v.etaSource))
      .filter((v) => v.etaAt !== null && p80FromWindow(d.now, v.etaAt, v.etaP90At) <= latestArrival)
      .sort(
        (a, b) => a.slotStart! - b.slotStart! || b.reliability - a.reliability || a.id.localeCompare(b.id),
      );
    for (const v of remote) {
      if (freeIn(d, slot, false) <= 0) break;
      propose(d, {
        kind: 'offer_earlier',
        visitId: v.id,
        fromSlotStart: v.slotStart,
        toSlotStart: slot.start,
        reason: 'slot_freed',
        params: { etaAt: v.etaAt },
        applyMode: remoteMode,
      });
    }
  }
}

/** Дефицит сырья — приоритет машинам с этим материалом (порядок окон не меняется, F1 не страдает). */
function raiseUrgentPriority(d: Draft, visits: readonly PlannerVisit[]): void {
  const mode = modeFor('urgency', d.input.settings.aiMode);
  if (!mode) return;
  for (const v of visits) {
    if (!['booked', 'en_route', 'arrived'].includes(v.status)) continue;
    if (v.materialUrgency < d.p.fairness.urgentU || v.priorityReasons.includes('material_urgent')) continue;
    const slot = d.slotOf.get(v.id) ?? null;
    d.changes.push({
      kind: 'priority',
      visitId: v.id,
      fromSlotStart: slot,
      toSlotStart: slot,
      reason: 'material_urgent',
      params: { urgency: round(v.materialUrgency) },
      applyMode: mode,
    });
  }
}

/**
 * Вызов важнее «заехать раньше»: вызванную машину обслуживают сейчас, и предложение того же прогона
 * («можно раньше» водителю или подсказка диспетчеру) только спорило бы с вызовом на телефоне.
 * Снимаем его и возвращаем зарезервированное под него место. Уже применённое (apply) не трогаем —
 * окно сменилось, вызов этому не противоречит.
 */
function withdrawOffers(d: Draft, visitId: string): void {
  for (let i = d.changes.length - 1; i >= 0; i--) {
    const c = d.changes[i]!;
    if (c.visitId !== visitId || c.kind !== 'offer_earlier' || c.applyMode === 'apply') continue;
    d.changes.splice(i, 1);
    if (c.toSlotStart !== c.fromSlotStart) adjustUsed(d, c.toSlotStart, -1);
  }
}

/**
 * Вызов на КПП: держим у каждой весовой callTargetPerBridge машин, вызывая по справедливому порядку.
 * Машины, которые диспетчер расставил вручную, идут первыми в его порядке. Пауза автовызова —
 * решение диспетчера: тогда ИИ молчит. Только что отозванную диспетчером машину (вызов был меньше
 * callExpiryMin назад, а она снова на стоянке) ИИ сразу не зовёт обратно.
 */
function callNext(d: Draft, visits: readonly PlannerVisit[]): void {
  const s = d.input.settings;
  if (!modeFor('call', s.aiMode) || s.callsPaused === true) return;
  const target = d.p.fairness.callTargetPerBridge;
  const room = d.input.weighbridgeQueues.reduce((acc, q) => acc + Math.max(0, target - q), 0);
  const inTransit = visits.filter((v) => v.status === 'called' && !d.expiredCalls.has(v.id)).length;
  let toCall = room - inTransit;
  if (toCall <= 0) return;

  const recalledMs = s.callExpiryMin * MINUTE;
  const waiting = visits.filter(
    (v) => v.status === 'arrived' && !d.expiredCalls.has(v.id) && !(v.calledAt !== null && d.now - v.calledAt < recalledMs),
  );
  const manualRank = new Map((d.input.manualOrder ?? []).map((id, i) => [id, i]));
  const manual = waiting.filter((v) => manualRank.has(v.id)).sort((a, b) => manualRank.get(a.id)! - manualRank.get(b.id)!);
  const aged = waiting
    .filter((v) => waitingMin(v, d.now) >= d.p.fairness.agingMin)
    .sort((a, b) => waitingMin(b, d.now) - waitingMin(a, d.now) || a.id.localeCompare(b.id));
  const earlyMs = s.callAheadMin * MINUTE;
  const inWindow = waiting
    .filter((v) => {
      const slot = d.slotOf.get(v.id) ?? null;
      return !v.standby && slot !== null && d.now >= slot - earlyMs;
    })
    .sort((a, b) => {
      const urgentA = a.materialUrgency >= d.p.fairness.urgentU;
      const urgentB = b.materialUrgency >= d.p.fairness.urgentU;
      return (
        (d.slotOf.get(a.id) ?? 0) - (d.slotOf.get(b.id) ?? 0) ||
        Number(urgentB) - Number(urgentA) ||
        (a.arrivedAt ?? 0) - (b.arrivedAt ?? 0) ||
        a.id.localeCompare(b.id)
      );
    });
  const gapFillers = waiting
    .filter((v) => v.standby || (d.slotOf.get(v.id) ?? null) === null)
    .sort(byServiceOrder(d.now, d.p));

  const queue: PlannerVisit[] = [];
  for (const v of [...manual, ...aged, ...inWindow, ...gapFillers]) if (!queue.includes(v)) queue.push(v);
  for (const v of queue) {
    if (toCall <= 0) break;
    withdrawOffers(d, v.id);
    const applyMode = modeFor('call', s.aiMode, v.callCount >= d.p.fairness.maxCallAttempts)!;
    const wait = waitingMin(v, d.now);
    const reason: ReasonCode =
      wait >= d.p.fairness.agingMin
        ? 'aging'
        : v.materialUrgency >= d.p.fairness.urgentU
          ? 'material_urgent'
          : 'gate_free';
    const slot = d.slotOf.get(v.id) ?? null;
    d.changes.push({
      kind: 'call',
      visitId: v.id,
      fromSlotStart: slot,
      toSlotStart: slot,
      reason,
      params: { waitingMin: Math.round(wait), callCount: v.callCount },
      applyMode,
    });
    toCall -= 1;
  }
}

// ───────────────────────────── Справедливость ─────────────────────────────

export interface PlanItem {
  readonly visitId: string;
  readonly slotStart: number | null;
  /** У визита есть собственная причина оказаться позже: опоздание, поломка, неявка, приезд после льготы. */
  readonly mayMoveLater: boolean;
}

export interface FairnessViolation {
  readonly visitId: string;
  readonly before: number | null;
  readonly after: number | null;
}

export class FairnessError extends Error {
  constructor(readonly violations: readonly FairnessViolation[]) {
    super(`Нарушено правило F1 для визитов: ${violations.map((v) => v.visitId).join(', ')}`);
    this.name = 'FairnessError';
  }
}

/** План «как есть» с признаками F1 для каждого визита. */
export function planOf(input: PlannerInput, p: DomainParams = DEFAULT_PARAMS): PlanItem[] {
  const graceMs = input.settings.graceMin * MINUTE;
  return input.visits.map((v) => ({
    visitId: v.id,
    slotStart: v.slotStart,
    mayMoveLater: mayMoveLater(v, input.now, graceMs, p),
  }));
}

/**
 * План после изменений, принятых без участия водителя (apply и suggest — то, что может утвердить
 * диспетчер). Предложения водителю (offer) требуют его согласия и в проверку F1 не входят.
 */
export function applyChangesToPlan(plan: readonly PlanItem[], changes: readonly PlannerChange[]): PlanItem[] {
  const next = new Map(plan.map((item) => [item.visitId, item]));
  for (const c of changes) {
    if (c.applyMode === 'offer' || c.kind === 'call' || c.fromSlotStart === c.toSlotStart) continue;
    const item = next.get(c.visitId);
    if (item) next.set(c.visitId, { ...item, slotStart: c.toSlotStart });
  }
  return [...next.values()];
}

/** F1: визит без собственной причины не может потерять окно или получить более позднее. */
export function fairnessViolations(
  before: readonly PlanItem[],
  after: readonly PlanItem[],
): FairnessViolation[] {
  const afterById = new Map(after.map((item) => [item.visitId, item.slotStart]));
  const violations: FairnessViolation[] = [];
  for (const item of before) {
    if (item.slotStart === null || item.mayMoveLater) continue;
    const next = afterById.has(item.visitId) ? afterById.get(item.visitId)! : null;
    if (next === null || next > item.slotStart) {
      violations.push({ visitId: item.visitId, before: item.slotStart, after: next });
    }
  }
  return violations;
}

export function assertFair(before: readonly PlanItem[], after: readonly PlanItem[]): void {
  const violations = fairnessViolations(before, after);
  if (violations.length > 0) throw new FairnessError(violations);
}

// ───────────────────────────── Точка входа ─────────────────────────────

/**
 * Один прогон планировщика. Детерминирован: одинаковый вход → одинаковый список изменений
 * в одинаковом порядке. Бросает FairnessError, если результат нарушил бы F1 (ошибка в коде).
 */
export function replan(input: PlannerInput, p: DomainParams = DEFAULT_PARAMS): PlannerChange[] {
  const d = createDraft(input, p);
  const visits = [...input.visits].sort((a, b) => a.id.localeCompare(b.id));
  expireCalls(d, visits);
  releaseBreakdowns(d, visits);
  markStandby(d, visits);
  detectNoShows(d, visits);
  moveLate(d, visits);
  reslotAfterBreakdown(d, visits);
  fillFreedCapacity(d, visits);
  raiseUrgentPriority(d, visits);
  callNext(d, visits);
  const before = planOf(input, p);
  assertFair(before, applyChangesToPlan(before, d.changes));
  return d.changes;
}
