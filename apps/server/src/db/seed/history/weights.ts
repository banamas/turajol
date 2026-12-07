/**
 * Веса истории: брутто/тара по машине, заявленное нетто по накладной и вердикт по допуску.
 *
 * Обычный шум накладной ±0,2% — всё «в норме». Немного предупреждений (влажная глина и уголь)
 * и два критических расхождения, разобранных диспетчером. Карьер «Северный» вчера начал
 * понемногу приписывать (+0,6%, внутри допуска) — это видит только CUSUM, и тревога
 * срабатывает уже в демо-день.
 */
import type { WeightVerdict } from '@tz/shared';
import type { Rng } from '../random';
import { planAnchor } from './assign';
import { HISTORY_DAYS, type VisitPlan } from './plan';

export type WeightAnomaly = 'warning' | 'critical' | 'bias';

export interface VisitWeights {
  firstKg: number;
  secondKg: number;
  netKg: number;
  declaredKg: number;
  /** declared − net: > 0 — недовоз. */
  diffKg: number;
  /** В процентах от заявленного (0.6 = 0,6%). */
  diffPct: number;
  toleranceKg: number;
  verdict: WeightVerdict;
}

/** Поставщик с систематической припиской и число последних рейсов, где она уже есть. */
export const BIASED_SUPPLIER_ID = 'sup_north';
export const BIASED_TAIL_TRIPS = 4;
const BIAS_RANGE: readonly [number, number] = [0.005, 0.007];
const NOISE = 0.002;
/** Цена деления весов, кг (класс III, 60 т). */
const SCALE_DIVISION_KG = 20;

/**
 * Расписание расхождений по дням истории. Между двумя расхождениями одного поставщика —
 * минимум один полный день нормальных рейсов: CUSUM успевает «остыть», ложных тревог
 * в истории нет, а к «сегодня» у всех, кроме «Северного», он близок к нулю.
 * Последний день истории чистый по той же причине.
 */
const ANOMALY_SCHEDULE: readonly {
  supplierId: string;
  kind: 'warning' | 'critical';
  days: readonly number[];
}[] = [
  { supplierId: 'sup_clay2', kind: 'warning', days: [0, 4, 6, 8, 10, 12] },
  { supplierId: 'sup_clay2', kind: 'critical', days: [2] },
  { supplierId: 'sup_coal', kind: 'warning', days: [1, 5, 11] },
  { supplierId: 'sup_coal', kind: 'critical', days: [8] },
  { supplierId: 'sup_gypsum', kind: 'warning', days: [6] },
  { supplierId: 'sup_iron', kind: 'warning', days: [10] },
];
/** Во сколько допусков расхождение: предупреждение — 1…2, критическое — больше 2. */
const ANOMALY_FACTOR: Readonly<Record<'warning' | 'critical', readonly [number, number]>> = {
  warning: [1.2, 1.8],
  critical: [2.4, 3.2],
};

const roundTo = (x: number, step: number) => Math.round(x / step) * step;

export function planAnomalies(rng: Rng, plans: readonly VisitPlan[]): Map<VisitPlan, WeightAnomaly> {
  const anomalies = new Map<VisitPlan, WeightAnomaly>();
  const servedInbound = plans.filter((p) => p.outcome === 'served' && p.material.direction === 'inbound');

  for (const entry of ANOMALY_SCHEDULE) {
    for (const day of entry.days) {
      if (day >= HISTORY_DAYS) continue;
      const candidates = servedInbound.filter(
        (p) =>
          p.day.index === day && p.supplier.id === entry.supplierId && p.member?.driver.simulated === true,
      );
      if (candidates.length > 0) anomalies.set(rng.pick(candidates), entry.kind);
    }
  }

  const biased = servedInbound
    .filter((p) => p.supplier.id === BIASED_SUPPLIER_ID)
    .sort((a, b) => planAnchor(a) - planAnchor(b))
    .slice(-BIASED_TAIL_TRIPS);
  for (const plan of biased) anomalies.set(plan, 'bias');
  return anomalies;
}

/** Допуск: больший из процента от заявленного и минимума в кг. */
export function toleranceFor(plan: VisitPlan, declaredKg: number): number {
  return Math.max(plan.material.toleranceKg, (plan.material.tolerancePct / 100) * declaredKg);
}

export function verdictFor(diffKg: number, toleranceKg: number): WeightVerdict {
  const ratio = Math.abs(diffKg) / toleranceKg;
  if (ratio <= 1) return 'ok';
  return ratio <= 2 ? 'warning' : 'critical';
}

function declaredInbound(
  rng: Rng,
  plan: VisitPlan,
  netKg: number,
  anomaly: WeightAnomaly | undefined,
): number {
  if (anomaly === 'bias') return netKg * (1 + rng.between(BIAS_RANGE[0], BIAS_RANGE[1]));
  if (anomaly === 'warning' || anomaly === 'critical') {
    const [lo, hi] = ANOMALY_FACTOR[anomaly];
    return netKg + toleranceFor(plan, netKg) * rng.between(lo, hi);
  }
  return netKg * (1 + rng.between(-NOISE, NOISE));
}

export function computeWeights(rng: Rng, plan: VisitPlan, anomaly: WeightAnomaly | undefined): VisitWeights {
  if (!plan.member) throw new Error('History weights: visit without a vehicle');
  const v = plan.member.vehicle;
  // Не грузим выше законной полной массы — перегрузов в истории нет.
  const loadKg = roundTo(Math.min(v.maxPayloadKg * rng.between(0.9, 1), v.maxGrossKg - v.tareKg - 300), 10);
  const tare = () => roundTo(v.tareKg + rng.normal() * 40, SCALE_DIVISION_KG);

  let firstKg: number;
  let secondKg: number;
  let declaredKg: number;
  if (plan.material.direction === 'inbound') {
    // Привоз: брутто на въезде, тара после разгрузки.
    firstKg = roundTo(v.tareKg + loadKg + rng.normal() * 40, SCALE_DIVISION_KG);
    secondKg = tare();
    declaredKg = roundTo(declaredInbound(rng, plan, firstKg - secondKg, anomaly), 10);
  } else {
    // Вывоз: тара на въезде, брутто после погрузки; в накладной — заказанный объём.
    firstKg = tare();
    secondKg = roundTo(firstKg + loadKg, SCALE_DIVISION_KG);
    declaredKg = roundTo(loadKg, 100);
  }
  const netKg = Math.abs(firstKg - secondKg);
  const diffKg = declaredKg - netKg;
  const toleranceKg = Math.round(toleranceFor(plan, declaredKg));
  return {
    firstKg,
    secondKg,
    netKg,
    declaredKg,
    diffKg,
    diffPct: Math.round((diffKg / declaredKg) * 10_000) / 100,
    toleranceKg,
    verdict: verdictFor(diffKg, toleranceKg),
  };
}
