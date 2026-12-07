/**
 * Окна записи (research 2.1–2.3): ёмкость окна, сетка окон рабочего дня, флюидная модель очереди
 * к весовым по минутам и рекомендация трёх вариантов «Без очереди» / «Ближайший» / «Нужен заводу».
 *
 * Оценка окна (меньше — лучше): score = 1.0·W + 0.5·|t − t_feasible| + 20·u² − 15·U·[раннее],
 * где W — прогноз ожидания, u — загрузка окна, U — срочность сырья. Выпуклый штраф u² «размазывает»
 * пики: два наполовину занятых окна лучше одного полного.
 */
import type { SettingsDTO, SlotDTO, SlotHint, SlotTag } from '@tz/shared';
import { DAY, MINUTE, parseHm } from '@tz/shared';
import { leaveByAt, travelQuantileMs, type TravelModel } from './eta';
import { DEFAULT_PARAMS, type SlotParams } from './params';
import { normalQuantile } from './stats';

export type CapacitySettings = Pick<
  SettingsDTO,
  'slotMinutes' | 'weighbridgeCount' | 'weighMinutes' | 'walkInReservePct' | 'slotCapacity'
>;
export type GridSettings = Pick<SettingsDTO, 'workdayStart' | 'workdayEnd' | 'slotMinutes'>;
export type SlotSettings = CapacitySettings & GridSettings;

export interface SlotCapacity {
  /** Сколько машин окно физически пропускает. */
  readonly total: number;
  /** Сколько держим под машины без записи и срочные. */
  readonly reserve: number;
  /** Сколько можно записать заранее. */
  readonly bookable: number;
}

/** ⌊ρ·m·L / s⌋: m весовых, L минут в окне, s = 2 взвешивания × минуты на взвешивание. */
export function physicalSlotCapacity(s: CapacitySettings, p: SlotParams = DEFAULT_PARAMS.slots): number {
  const serviceMin = p.weighingsPerTruck * s.weighMinutes;
  if (serviceMin <= 0 || s.weighbridgeCount <= 0) return 0;
  // 1e-9 — защита от 5.999999 при точном делении.
  return Math.floor((p.rho * s.weighbridgeCount * s.slotMinutes) / serviceMin + 1e-9);
}

/**
 * Ёмкость окна. settings.slotCapacity — ручной предел диспетчера: он может только уменьшить
 * физическую ёмкость (например, одна весовая на поверке), но не превысить её.
 */
export function slotCapacity(s: CapacitySettings, p: SlotParams = DEFAULT_PARAMS.slots): SlotCapacity {
  const physical = physicalSlotCapacity(s, p);
  const total = s.slotCapacity > 0 ? Math.min(s.slotCapacity, physical) : physical;
  const reserve = Math.min(total, Math.round(total * s.walkInReservePct));
  return { total, reserve, bookable: total - reserve };
}

/** Неиспользованный резерв открывается для записи за 2 ч до начала окна. */
export function bookableCapacity(
  cap: SlotCapacity,
  slotStart: number,
  now: number,
  p: SlotParams = DEFAULT_PARAMS.slots,
): number {
  return now >= slotStart - p.reserveReleaseMs ? cap.total : cap.bookable;
}

export interface SlotWindow {
  readonly start: number;
  readonly end: number;
}

/** Окна записи на местные сутки (dayStart — 00:00 по заводу); рабочее окно может переходить через полночь. */
export function buildSlotGrid(dayStart: number, s: GridSettings): SlotWindow[] {
  const step = s.slotMinutes * MINUTE;
  const open = dayStart + parseHm(s.workdayStart) * MINUTE;
  let close = dayStart + parseHm(s.workdayEnd) * MINUTE;
  if (close <= open) close += DAY;
  const grid: SlotWindow[] = [];
  for (let start = open; start + step <= close; start += step) grid.push({ start, end: start + step });
  return grid;
}

/** Пропускная способность весовых, машин в минуту. */
export function serviceRatePerMin(
  s: Pick<SettingsDTO, 'weighbridgeCount' | 'weighMinutes'>,
  p: SlotParams = DEFAULT_PARAMS.slots,
): number {
  return s.weighbridgeCount / (p.weighingsPerTruck * s.weighMinutes);
}

// ───────────────────────────── Флюидная модель очереди ─────────────────────────────

export interface QueueSimulationInput {
  readonly initialQueue: number;
  /** Ожидаемое число прибытий в каждую минуту моделирования. */
  readonly arrivalsPerMin: readonly number[];
  readonly serviceRatePerMin: number;
}

/** q(t+1) = max(0, q(t) + λ(t) − μ). Возвращает длину очереди в начале каждой минуты. */
export function simulateQueue(input: QueueSimulationInput): number[] {
  const out: number[] = [];
  let q = Math.max(0, input.initialQueue);
  for (const lambda of input.arrivalsPerMin) {
    out.push(q);
    q = Math.max(0, q + lambda - input.serviceRatePerMin);
  }
  return out;
}

interface ArrivalProfileInput {
  readonly grid: readonly SlotWindow[];
  readonly bookedBySlot: ReadonlyMap<number, number>;
  readonly from: number;
  readonly minutes: number;
  readonly pShow: number;
  readonly walkInsPerSlot: number;
}

/** Записанные приезжают равномерно вокруг начала окна, машины без записи — в течение окна. */
function arrivalProfile(input: ArrivalProfileInput, p: SlotParams): number[] {
  const perMin = new Array<number>(input.minutes).fill(0);
  const spread = (fromMs: number, toMs: number, amount: number) => {
    const first = Math.floor((fromMs - input.from) / MINUTE);
    const last = Math.ceil((toMs - input.from) / MINUTE);
    const width = last - first;
    if (width <= 0 || amount <= 0) return;
    for (let m = Math.max(0, first); m < Math.min(input.minutes, last); m++) perMin[m]! += amount / width;
  };
  for (const slot of input.grid) {
    const booked = input.bookedBySlot.get(slot.start) ?? 0;
    spread(
      slot.start - p.arrivalSpreadBeforeMin * MINUTE,
      slot.start + p.arrivalSpreadAfterMin * MINUTE,
      booked * input.pShow,
    );
    spread(slot.start, slot.end, input.walkInsPerSlot);
  }
  return perMin;
}

// ───────────────────────────── Рекомендация ─────────────────────────────

export interface SlotRecommendationInput {
  readonly now: number;
  /** Начало местных суток (00:00 по заводу), для которых строим окна. */
  readonly dayStart: number;
  readonly settings: SlotSettings;
  /** Сколько визитов уже занимают окно (ключ — начало окна). */
  readonly bookedBySlot: ReadonlyMap<number, number>;
  /** Сколько машин сейчас ждут весовую (прибыли и ещё не взвешены). */
  readonly currentQueue: number;
  /** Время в пути водителя; null — неизвестно, откуда он едет. */
  readonly travel: TravelModel | null;
  /** Срочность материала 0..1 (см. stock.ts). */
  readonly materialUrgency: number;
  readonly expectedWalkInsPerSlot?: number;
  readonly pShow?: number;
  /** Окно, которое водитель уже занимает (перенос записи): его собственное место не считаем занятым. */
  readonly ownSlotStart?: number | null;
  /** 'reachable' — только окна, на которые водитель успевает (по умолчанию); 'all' — весь день с подсказками. */
  readonly visibility?: 'reachable' | 'all';
}

export interface SlotRecommendation {
  /** Окна в хронологическом порядке. */
  readonly slots: SlotDTO[];
  /** До трёх рекомендованных, лучший первым — он выбран по умолчанию. */
  readonly recommended: SlotDTO[];
  /** Самое раннее время, к которому водитель реально успевает. */
  readonly feasibleFrom: number;
}

interface ScoredSlot {
  readonly window: SlotWindow;
  readonly capacity: number;
  readonly booked: number;
  readonly load: number;
  readonly waitMin: number | null;
  readonly past: boolean;
  readonly feasible: boolean;
  readonly available: boolean;
  readonly early: boolean;
  readonly score: number;
}

function predictedWaits(
  input: SlotRecommendationInput,
  grid: readonly SlotWindow[],
  booked: ReadonlyMap<number, number>,
  p: SlotParams,
): Map<number, number> {
  const waits = new Map<number, number>();
  const first = grid[0];
  const last = grid[grid.length - 1];
  if (!first || !last) return waits;
  const dayStarted = input.now >= first.start - p.arrivalSpreadBeforeMin * MINUTE;
  const from = Math.max(input.now, first.start - p.arrivalSpreadBeforeMin * MINUTE);
  const minutes = Math.max(0, Math.ceil((last.end + p.simulationTailMin * MINUTE - from) / MINUTE));
  const mu = serviceRatePerMin(input.settings, p);
  if (minutes === 0 || mu <= 0) return waits;
  const queue = simulateQueue({
    initialQueue: dayStarted ? input.currentQueue : 0,
    arrivalsPerMin: arrivalProfile(
      {
        grid,
        bookedBySlot: booked,
        from,
        minutes,
        pShow: input.pShow ?? p.defaultPShow,
        walkInsPerSlot: input.expectedWalkInsPerSlot ?? 0,
      },
      p,
    ),
    serviceRatePerMin: mu,
  });
  for (const slot of grid) {
    const a = Math.max(0, Math.floor((slot.start - from) / MINUTE));
    const b = Math.min(minutes, Math.ceil((slot.end - from) / MINUTE));
    if (b <= a) continue;
    let sum = 0;
    for (let m = a; m < b; m++) sum += queue[m]!;
    waits.set(slot.start, sum / (b - a) / mu);
  }
  return waits;
}

/** Самое раннее начало окна, к которому водитель успевает с вероятностью feasibleQuantile. */
export function feasibleArrivalAt(
  now: number,
  travel: TravelModel | null,
  p: SlotParams = DEFAULT_PARAMS.slots,
): number {
  return travel
    ? Math.round(now + travelQuantileMs(travel, normalQuantile(p.feasibleQuantile)))
    : now + p.minLeadMin * MINUTE;
}

function hintsFor(s: ScoredSlot, feasibleFrom: number, urgency: number, p: SlotParams): SlotHint[] {
  if (s.past) return ['past'];
  const hints: SlotHint[] = [];
  if (!s.feasible) hints.push('too_early_for_eta');
  else if (s.window.start - feasibleFrom <= p.fitsEtaWindowMin * MINUTE) hints.push('fits_eta');
  if (s.booked >= s.capacity) hints.push('full');
  else if (s.load >= p.highLoad) hints.push('high_load');
  else if (s.load <= p.lowLoad) hints.push('low_load');
  if (urgency >= p.materialUrgentU && s.feasible && s.early) hints.push('material_urgent');
  return hints;
}

/**
 * Выбор до трёх вариантов с ярлыками. Каждый ярлык обещает ровно то, что написано:
 * «Ближайший» — самое раннее доступное окно, «Без очереди» — лучшее по оценке среди окон
 * с коротким ожиданием, «Нужен заводу» — только при реальной срочности сырья.
 *
 * Самое раннее окно и само спокойное — оно одно получает «Без очереди» (водитель видит
 * «Ближайший · без очереди»: что окно первое, клиент знает по времени). Второе, более позднее
 * «Без очереди» рядом с ним было бы дублем. Спокойных окон нет — «Без очереди» не ставим никому.
 */
function pickTags(candidates: readonly ScoredSlot[], urgency: number, p: SlotParams): Map<number, SlotTag> {
  const tags = new Map<number, SlotTag>();
  const free = () => candidates.filter((c) => !tags.has(c.window.start));
  const byScore = (list: readonly ScoredSlot[]) =>
    [...list].sort((a, b) => a.score - b.score || a.window.start - b.window.start);
  const isCalm = (c: ScoredSlot) => (c.waitMin ?? 0) <= p.noQueueMaxWaitMin && c.load < p.highLoad;

  const earliest = candidates[0];
  if (earliest && isCalm(earliest)) tags.set(earliest.window.start, 'no_queue');
  else {
    if (earliest) tags.set(earliest.window.start, 'earliest');
    const noQueue = byScore(free().filter(isCalm))[0];
    if (noQueue) tags.set(noQueue.window.start, 'no_queue');
  }

  if (urgency >= p.materialUrgentU) {
    const needed = byScore(free().filter((c) => c.early))[0];
    if (needed) tags.set(needed.window.start, 'plant_needs');
  }
  return tags;
}

export function recommendSlots(
  input: SlotRecommendationInput,
  p: SlotParams = DEFAULT_PARAMS.slots,
): SlotRecommendation {
  const grid = buildSlotGrid(input.dayStart, input.settings);
  const cap = slotCapacity(input.settings, p);
  const booked = new Map(input.bookedBySlot);
  if (input.ownSlotStart != null && (booked.get(input.ownSlotStart) ?? 0) > 0) {
    booked.set(input.ownSlotStart, booked.get(input.ownSlotStart)! - 1);
  }
  const feasibleFrom = feasibleArrivalAt(input.now, input.travel, p);
  const waits = predictedWaits(input, grid, booked, p);
  const urgency = Math.min(1, Math.max(0, input.materialUrgency));

  const scored: ScoredSlot[] = grid.map((window) => {
    const capacity = bookableCapacity(cap, window.start, input.now, p);
    const count = booked.get(window.start) ?? 0;
    const load = capacity > 0 ? count / capacity : 1;
    const past = window.end <= input.now;
    const feasible = !past && window.start >= feasibleFrom;
    const early = window.start - feasibleFrom <= p.urgentWindowMin * MINUTE;
    const waitMin = past ? null : (waits.get(window.start) ?? 0);
    const score =
      p.waitWeight * (waitMin ?? 0) +
      p.distanceWeight * (Math.abs(window.start - feasibleFrom) / MINUTE) +
      p.loadWeight * load * load -
      p.urgencyWeight * urgency * (early ? 1 : 0);
    return {
      window,
      capacity,
      booked: count,
      load,
      waitMin,
      past,
      feasible,
      available: feasible && count < capacity,
      early,
      score,
    };
  });

  const candidates = scored.filter((s) => s.available);
  const tags = pickTags(candidates, urgency, p);
  const toDto = (s: ScoredSlot): SlotDTO => ({
    start: s.window.start,
    end: s.window.end,
    capacity: s.capacity,
    booked: s.booked,
    load: Math.round(s.load * 100) / 100,
    available: s.available,
    recommended: tags.has(s.window.start),
    predictedWaitMin: s.waitMin === null ? null : Math.round(s.waitMin),
    hints: hintsFor(s, feasibleFrom, urgency, p),
    tag: tags.get(s.window.start) ?? null,
    leaveAt: input.travel
      ? roundDown(leaveByAt(s.window.start, input.travel), p.leaveAtRoundMin * MINUTE)
      : null,
  });

  const visible = (input.visibility ?? 'reachable') === 'all' ? scored : scored.filter((s) => s.feasible);
  const recommended = candidates
    .filter((s) => tags.has(s.window.start))
    .sort((a, b) => a.score - b.score || a.window.start - b.window.start)
    .slice(0, p.maxRecommendations)
    .map(toDto);
  return { slots: visible.map(toDto), recommended, feasibleFrom };
}

function roundDown(ms: number, step: number): number {
  return Math.floor(ms / step) * step;
}
