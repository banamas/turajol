/**
 * Показатели пилота (research 6) по строкам визитов. Определения совпадают с тем, что обещаем жюри:
 *  - «по записи» — заезды на КПП в [начало окна − 15, конец окна + 15] ÷ ВСЕ заезды, включая машины без записи;
 *  - ожидание у ворот — первое взвешивание минус первое обнаружение (геозона, иначе КПП);
 *  - оборот — выезд минус въезд; рейсов — завершённые выезды;
 *  - расхождения — вердикты warning и critical, «спорные кг» — сумма недовеса по ним (заявлено > нетто);
 *  - загрузка весовых — взвешивания × минуты взвешивания ÷ (весовых × прошедшее время).
 * Строки визитов из БД (visits) подходят без преобразования.
 */
import type { Channel, HourlyPointDTO, KpiDTO, SettingsDTO, VisitStatus, WeightVerdict } from '@tz/shared';
import { HOUR, MINUTE, ON_SITE_STATUSES, parseHm, toLocalParts } from '@tz/shared';
import { DEFAULT_PARAMS, type KpiParams } from './params';
import { mean, median, quantile } from './stats';

export interface KpiVisitRow {
  readonly status: VisitStatus;
  readonly channel: Channel;
  readonly slotStart: number | null;
  readonly slotEnd: number | null;
  readonly arrivedAt: number | null;
  readonly gateInAt: number | null;
  readonly weigh1At: number | null;
  readonly weigh2At: number | null;
  readonly gateOutAt: number | null;
  readonly verdict: WeightVerdict | null;
  readonly diffKg: number | null;
}

/** Показатели «до внедрения» из аудита. */
export interface KpiBaseline {
  readonly gateWaitMin: number;
  readonly trucksPerShift: number;
  /** Дневная смена, в которой мерили trucksPerShift: местное начало и длительность. */
  readonly shiftStartMin: number;
  readonly shiftHours: number;
  /** Заезды по часам, начиная с hourlyStartHour местного времени. */
  readonly hourly: readonly number[];
  readonly hourlyStartHour: number;
}

export function baselineFromSettings(
  s: Pick<
    SettingsDTO,
    'baselineGateWaitMin' | 'baselineTrucksPerShift' | 'baselineHourly' | 'workdayStart' | 'shifts'
  >,
): KpiBaseline {
  const dayShift = s.shifts[0];
  const shiftStartMin = dayShift ? parseHm(dayShift.start) : parseHm(s.workdayStart);
  const shiftEndMin = dayShift ? parseHm(dayShift.end) : shiftStartMin + 12 * 60;
  const shiftMinutes = (((shiftEndMin - shiftStartMin) % 1440) + 1440) % 1440 || 1440;
  return {
    gateWaitMin: s.baselineGateWaitMin,
    trucksPerShift: s.baselineTrucksPerShift,
    shiftStartMin,
    shiftHours: shiftMinutes / 60,
    hourly: s.baselineHourly,
    hourlyStartHour: Math.floor(parseHm(s.workdayStart) / 60),
  };
}

export interface KpiInput {
  readonly from: number;
  readonly to: number;
  readonly now: number;
  readonly utcOffsetMin: number;
  readonly rows: readonly KpiVisitRow[];
  readonly baseline: KpiBaseline;
  readonly weighbridgeCount: number;
  readonly weighMinutes: number;
}

const inRange = (t: number | null, from: number, to: number): t is number =>
  t !== null && t >= from && t < to;
const round1 = (x: number) => Math.round(x * 10) / 10;

/** Первое обнаружение машины у завода: геозона стоянки, иначе камера КПП. */
function firstDetection(r: KpiVisitRow): number | null {
  return r.arrivedAt ?? r.gateInAt;
}

/** Заезд по записи: на КПП в пределах окна ± допуск. */
export function arrivedBySlot(r: KpiVisitRow, p: KpiParams = DEFAULT_PARAMS.kpi): boolean {
  if (r.gateInAt === null || r.slotStart === null || r.slotEnd === null) return false;
  const tol = p.bySlotToleranceMin * MINUTE;
  return r.gateInAt >= r.slotStart - tol && r.gateInAt <= r.slotEnd + tol;
}

export interface GateWaitStats {
  readonly n: number;
  readonly meanMin: number;
  readonly medianMin: number;
  readonly p90Min: number;
  /** Ожидание с часами от max(прибытие, начало окна − 15): не наказывает систему за ранний приезд. */
  readonly adjustedMeanMin: number;
}

export function gateWaitStats(
  rows: readonly KpiVisitRow[],
  from: number,
  to: number,
  p: KpiParams = DEFAULT_PARAMS.kpi,
): GateWaitStats {
  const raw: number[] = [];
  const adjusted: number[] = [];
  for (const r of rows) {
    const detected = firstDetection(r);
    if (!inRange(r.weigh1At, from, to) || detected === null || r.weigh1At < detected) continue;
    raw.push((r.weigh1At - detected) / MINUTE);
    const clockStart =
      r.slotStart === null ? detected : Math.max(detected, r.slotStart - p.bySlotToleranceMin * MINUTE);
    adjusted.push(Math.max(0, r.weigh1At - clockStart) / MINUTE);
  }
  if (raw.length === 0) return { n: 0, meanMin: 0, medianMin: 0, p90Min: 0, adjustedMeanMin: 0 };
  return {
    n: raw.length,
    meanMin: round1(mean(raw)),
    medianMin: round1(median(raw)),
    p90Min: round1(quantile(raw, 0.9)),
    adjustedMeanMin: round1(mean(adjusted)),
  };
}

/** Пересечение двух интервалов, мс. */
function overlapMs(a0: number, a1: number, b0: number, b1: number): number {
  return Math.max(0, Math.min(a1, b1) - Math.max(a0, b0));
}

/** Базовое число рейсов, пропорционально пересечению периода с дневными сменами (каждые сутки). */
function baselineCompleted(from: number, to: number, input: KpiInput): number {
  const b = input.baseline;
  if (to <= from || b.shiftHours <= 0) return 0;
  const offsetMs = input.utcOffsetMin * MINUTE;
  const dayMs = 24 * HOUR;
  const firstDay = Math.floor((from + offsetMs) / dayMs) * dayMs - offsetMs - dayMs;
  let covered = 0;
  for (let day = firstDay; day < to; day += dayMs) {
    const shiftStart = day + b.shiftStartMin * MINUTE;
    covered += overlapMs(from, to, shiftStart, shiftStart + b.shiftHours * HOUR);
  }
  return round1((b.trucksPerShift * covered) / (b.shiftHours * HOUR));
}

export function computeKpi(input: KpiInput, p: KpiParams = DEFAULT_PARAMS.kpi): KpiDTO {
  const { from, to, rows } = input;
  const elapsedEnd = Math.min(to, input.now);

  const arrivals = rows.filter((r) => inRange(r.gateInAt, from, to));
  const bySlot = arrivals.filter((r) => arrivedBySlot(r, p)).length;

  const completed = rows.filter((r) => r.status === 'completed' && inRange(r.gateOutAt, from, to));
  const turnarounds = completed
    .filter((r) => r.gateInAt !== null && r.gateOutAt! >= r.gateInAt)
    .map((r) => (r.gateOutAt! - r.gateInAt!) / MINUTE);

  const flagged = rows.filter(
    (r) => (r.verdict === 'warning' || r.verdict === 'critical') && inRange(r.weigh2At, from, to),
  );
  const weighings =
    rows.filter((r) => inRange(r.weigh1At, from, elapsedEnd)).length +
    rows.filter((r) => inRange(r.weigh2At, from, elapsedEnd)).length;
  const availableMin = (input.weighbridgeCount * Math.max(0, elapsedEnd - from)) / MINUTE;
  const utilPct =
    availableMin > 0 ? Math.min(100, ((weighings * input.weighMinutes) / availableMin) * 100) : 0;

  return {
    from,
    to,
    arrivals: arrivals.length,
    bySlotPct: arrivals.length > 0 ? round1((bySlot / arrivals.length) * 100) : 0,
    avgGateWaitMin: gateWaitStats(rows, from, to, p).meanMin,
    baselineGateWaitMin: input.baseline.gateWaitMin,
    avgTurnaroundMin: turnarounds.length > 0 ? round1(mean(turnarounds)) : 0,
    completed: completed.length,
    baselineCompleted: baselineCompleted(from, elapsedEnd, input),
    onSite: rows.filter((r) => ON_SITE_STATUSES.includes(r.status)).length,
    waiting: rows.filter((r) => r.status === 'arrived' || r.status === 'called').length,
    enRoute: rows.filter((r) => r.status === 'en_route').length,
    noShows: rows.filter((r) => r.status === 'no_show' && inRange(r.slotStart, from, to)).length,
    discrepancies: flagged.length,
    flaggedKg: Math.round(flagged.reduce((acc, r) => acc + Math.max(0, r.diffKg ?? 0), 0)),
    weighbridgeUtilPct: round1(utilPct),
  };
}

export interface HourlyInput {
  readonly from: number;
  readonly to: number;
  readonly utcOffsetMin: number;
  readonly rows: readonly KpiVisitRow[];
  readonly baseline: KpiBaseline;
  /** Физическая ёмкость окна (slotCapacity) и длина окна — для пропускной способности в час. */
  readonly slotCapacity: number;
  readonly slotMinutes: number;
}

/** По часам: база аудита, запланировано (окна), фактически заехало на КПП, пропускная способность. */
export function computeHourly(input: HourlyInput): HourlyPointDTO[] {
  const offsetMs = input.utcOffsetMin * MINUTE;
  const firstHour = Math.floor((input.from + offsetMs) / HOUR) * HOUR - offsetMs;
  const capacity = input.slotMinutes > 0 ? (input.slotCapacity * 60) / input.slotMinutes : 0;
  const points: HourlyPointDTO[] = [];
  for (let hour = firstHour; hour < input.to; hour += HOUR) {
    const localHour = toLocalParts(hour, input.utcOffsetMin).hour;
    const baseline = input.baseline.hourly[localHour - input.baseline.hourlyStartHour] ?? 0;
    const end = hour + HOUR;
    points.push({
      hour,
      baseline,
      planned: input.rows.filter((r) => r.status !== 'cancelled' && inRange(r.slotStart, hour, end)).length,
      actual: input.rows.filter((r) => inRange(r.gateInAt, hour, end)).length,
      capacity,
    });
  }
  return points;
}
