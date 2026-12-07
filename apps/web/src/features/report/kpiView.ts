/**
 * Как читать показатели отчёта (docs/DATA_PRINCIPLES.md §2): число + «было» + «цель» + достигнута ли цель.
 * Нет данных — нет числа (сервер присылает нули, но «0 мин ожидания» до первого взвешивания — неправда).
 */
import type { HourlyPointDTO, KpiDTO, ShiftDTO, VisitDTO } from '@tz/shared';
import { isTKey, type TFunction } from '@/lib/i18n';

/** Цели пилота (слайд 8 питча, PRODUCT.md R-01). */
export const PILOT_TARGETS = {
  bySlotPct: 80,
  gateWaitReduction: 0.5,
  throughputGrowth: 0.2,
} as const;

/**
 * Есть ли за период хоть одно первое взвешивание: среднее ожидание у ворот сервер считает
 * «от приезда до первых весов». Без них он присылает 0 — это не «ожидание сократилось на 100 %», а «нет данных».
 */
export function hasGateWaitSample(
  visits: readonly VisitDTO[],
  period: { from: number; to: number },
): boolean {
  return visits.some(
    ({ times }) => times.weigh1At !== null && times.weigh1At >= period.from && times.weigh1At < period.to,
  );
}

/** Название смены: известные смены (day/night) переводим, своё название из настроек показываем как есть. */
export function shiftName(t: TFunction, shift: ShiftDTO): string {
  const key = `report.period.shifts.${shift.id}`;
  return isTKey(key) ? t(key) : shift.name;
}

export interface WaitStatement {
  valueMin: number;
  baselineMin: number;
  /** Цель пилота: вдвое меньше, чем до внедрения, — округлена вверх до минуты. */
  targetMin: number;
  reached: boolean;
}

/** «Ожидание у ворот: 9 мин — было 95 мин, цель ≤ 48 мин ✓»; null — ещё никого не взвесили. */
export function waitStatement(kpi: KpiDTO, measured: boolean): WaitStatement | null {
  if (!measured) return null;
  const targetMin = Math.ceil(kpi.baselineGateWaitMin * (1 - PILOT_TARGETS.gateWaitReduction));
  return {
    valueMin: kpi.avgGateWaitMin,
    baselineMin: kpi.baselineGateWaitMin,
    targetMin,
    reached: kpi.avgGateWaitMin <= targetMin,
  };
}

export interface TrucksStatement {
  completed: number;
  /** «Было» — за ту же часть смены (пока смена идёт) или за всю смену; null — аудит этот период не мерил. */
  baseline: number | null;
  target: number | null;
  reached: boolean | null;
  /** Смена ещё идёт — сравниваем «к этому часу». */
  live: boolean;
}

/** «Машин обслужено: 41 — к этому часу было 38, цель 46». */
export function trucksStatement(kpi: KpiDTO, inProgress: boolean): TrucksStatement {
  if (kpi.baselineCompleted <= 0) {
    return { completed: kpi.completed, baseline: null, target: null, reached: null, live: inProgress };
  }
  const baseline = Math.round(kpi.baselineCompleted);
  const target = Math.ceil(kpi.baselineCompleted * (1 + PILOT_TARGETS.throughputGrowth));
  return { completed: kpi.completed, baseline, target, reached: kpi.completed >= target, live: inProgress };
}

export interface BySlotStatement {
  pct: number;
  onTime: number;
  arrivals: number;
  target: number;
  reached: boolean;
}

/** «Заезды в своё окно: 86 % — 55 из 64, цель ≥ 80 %»; null — заездов ещё не было. */
export function bySlotStatement(kpi: KpiDTO): BySlotStatement | null {
  if (kpi.arrivals === 0) return null;
  const pct = Math.round(kpi.bySlotPct);
  return {
    pct,
    onTime: Math.round((kpi.bySlotPct / 100) * kpi.arrivals),
    arrivals: kpi.arrivals,
    target: PILOT_TARGETS.bySlotPct,
    reached: kpi.bySlotPct >= PILOT_TARGETS.bySlotPct,
  };
}

export interface HourlyTakeaway {
  baselinePeak: { hour: number; value: number } | null;
  capacity: number | null;
  /** Самый загруженный час сегодня (по факту); null — заездов ещё не было. */
  actualPeak: { hour: number; value: number } | null;
}

function peakOf(points: readonly HourlyPointDTO[], pick: (p: HourlyPointDTO) => number) {
  let best: { hour: number; value: number } | null = null;
  for (const point of points) {
    const value = pick(point);
    if (value > 0 && (!best || value > best.value)) best = { hour: point.hour, value };
  }
  return best;
}

/** Вывод под графиком: пик «до» против пропускной способности весов и пик сегодня. */
export function hourlyTakeaway(points: readonly HourlyPointDTO[]): HourlyTakeaway {
  const capacities = points.map((p) => p.capacity).filter((c) => c > 0);
  return {
    baselinePeak: peakOf(points, (p) => p.baseline),
    capacity: capacities.length > 0 ? Math.max(...capacities) : null,
    actualPeak: peakOf(points, (p) => p.actual),
  };
}

/**
 * Рейсы вне допуска для «Где теряем деньги». Сервер считает в них и недовес, и перевес, а «спорный вес»
 * (flaggedKg) — только недовезённые кг. Если он ноль, все такие рейсы — с перевесом: это в пользу завода,
 * и писать «спорный вес 0 т» нельзя.
 */
export type DiscrepancySummary =
  | { kind: 'none' }
  | { kind: 'short'; trips: number; shortKg: number }
  | { kind: 'over'; trips: number };

export function discrepancySummary(kpi: Pick<KpiDTO, 'discrepancies' | 'flaggedKg'>): DiscrepancySummary {
  if (kpi.discrepancies <= 0) return { kind: 'none' };
  return kpi.flaggedKg > 0
    ? { kind: 'short', trips: kpi.discrepancies, shortKg: kpi.flaggedKg }
    : { kind: 'over', trips: kpi.discrepancies };
}
