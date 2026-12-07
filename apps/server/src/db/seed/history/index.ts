/**
 * Генерация 14 дней истории пилота до «сегодня» (сегодняшние записи создаёт симулятор).
 * Чистая функция от (now, utcOffsetMin, парк): БД не трогает, возвращает строки и статистику.
 */
import { DAY, MINUTE, startOfLocalDay, toLocalParts } from '@tz/shared';
import type { SupplierStatsRow } from '../../types';
import type { FleetMember } from '../fleet';
import { Rng } from '../random';
import { materialById, supplierById } from '../world';
import { assignDrivers } from './assign';
import {
  buildDayParams,
  HISTORY_DAYS,
  planDay,
  type DayParams,
  type ForcedVisit,
  type VisitPlan,
} from './plan';
import { HistoryRowBuilder, isAssigned, type AssignedPlan, type HistoryRows } from './rows';
import { computeDriverStats, computeSupplierStats, type DriverStats, type WeighedVisit } from './stats';
import { dailyStockMovements } from './stock';
import { computeWeights, planAnomalies, type VisitWeights } from './weights';

export { HISTORY_DAYS } from './plan';
export { BIASED_SUPPLIER_ID } from './weights';
export { CUSUM } from './stats';
export type { DriverStats } from './stats';

export interface HistoryInput {
  now: number;
  utcOffsetMin: number;
  fleet: readonly FleetMember[];
}

export interface History {
  /** Начало первого дня истории. */
  from: number;
  /** Начало «сегодня» — история строго раньше. */
  to: number;
  rows: HistoryRows;
  supplierStats: SupplierStatsRow[];
  driverStats: Map<string, DriverStats>;
}

/** Демо-водитель ездит по будням и в субботу — у него к демо уже есть история и серия «вовремя». */
function forcedVisitsFor(day: DayParams, fleet: readonly FleetMember[], utcOffsetMin: number): ForcedVisit[] {
  if (toLocalParts(day.dayStart + DAY / 2, utcOffsetMin).weekday === 0) return [];
  return fleet
    .filter((m) => !m.driver.simulated)
    .map((member) => {
      const supplier = supplierById(member.supplierId);
      return { member, supplier, material: materialById(supplier.materialId) };
    });
}

/** Критическое расхождение держит машину на проверке: выезд позже на время разбора. */
function weighAll(rng: Rng, plans: readonly AssignedPlan[]): Map<VisitPlan, VisitWeights> {
  const anomalies = planAnomalies(rng, plans);
  const weights = new Map<VisitPlan, VisitWeights>();
  for (const plan of plans) {
    if (!plan.served) continue;
    const w = computeWeights(rng, plan, anomalies.get(plan));
    if (w.verdict === 'critical') plan.served.gateOutAt += Math.round(rng.between(10, 25)) * MINUTE;
    weights.set(plan, w);
  }
  return weights;
}

export function generateHistory({ now, utcOffsetMin, fleet }: HistoryInput): History {
  const to = startOfLocalDay(now, utcOffsetMin);
  const planRng = new Rng('history/plan');
  const days = buildDayParams(planRng, to, utcOffsetMin);
  const plans = days.flatMap((day) => planDay(planRng, day, forcedVisitsFor(day, fleet, utcOffsetMin)));
  assignDrivers(new Rng('history/drivers'), plans, fleet);
  const assigned = plans.filter(isAssigned);
  if (assigned.length !== plans.length) throw new Error('History: some visits were left without a driver');

  const weights = weighAll(new Rng('history/weights'), assigned);
  // Номера рейсов идут в порядке создания записей, как в живой системе.
  const ordered = [...assigned].sort((a, b) => a.bookedAt - b.bookedAt);
  const builder = new HistoryRowBuilder(new Rng('history/rows'), utcOffsetMin);
  ordered.forEach((plan, i) => builder.addVisit({ plan, weights: weights.get(plan), seq: i + 1 }));

  const weighed: WeighedVisit[] = [];
  for (const [plan, w] of weights) {
    if (plan.served) weighed.push({ plan, weights: w, weigh2At: plan.served.weigh2At });
  }
  const supplierStats = computeSupplierStats(weighed);
  for (const alarm of supplierStats.alarms) builder.addSupplierBiasAlert(alarm);

  const stockRng = new Rng('history/stock');
  builder.rows.stockMovements.push(
    ...dailyStockMovements(stockRng, days, builder.rows.stockMovements, () => builder.newId('sm')),
  );

  return {
    from: to - HISTORY_DAYS * DAY,
    to,
    rows: builder.rows,
    supplierStats: supplierStats.rows,
    driverStats: computeDriverStats(assigned),
  };
}
