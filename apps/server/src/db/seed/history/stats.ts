/**
 * Накопленная статистика по итогам истории: CUSUM поставщиков и пунктуальность водителей.
 * Считается из тех же визитов, что лежат в БД, — значит, согласована с историей.
 */
import type { SupplierStatsRow } from '../../types';
import { SUPPLIERS } from '../world';
import { planAnchor } from './assign';
import type { VisitPlan } from './plan';
import type { VisitWeights } from './weights';

/**
 * Параметры CUSUM (docs/research/algorithms.md §3.5): x = (заявлено − нетто)/заявлено,
 * z = (x − μ₀)/σ с ограничением ±4, S = max(0, S + z − k), тревога при S > h.
 * μ₀ = 0: у известняка один поставщик, «базовый уровень по всем поставщикам» поглотил бы сдвиг.
 */
export const CUSUM = { mu0: 0, sigma: 0.005, k: 0.5, h: 5, zLimit: 4 } as const;

/** Обслуженный визит с весами — исходные данные для CUSUM. */
export interface WeighedVisit {
  plan: VisitPlan;
  weights: VisitWeights;
  weigh2At: number;
}

export interface CusumAlarm {
  supplierId: string;
  materialId: string;
  at: number;
  /** Средний сдвиг (доля) за серию, на которой сработала тревога. */
  shift: number;
  trips: number;
}

export interface SupplierStatsResult {
  rows: SupplierStatsRow[];
  alarms: CusumAlarm[];
}

function emptyStats(supplierId: string, materialId: string): SupplierStatsRow {
  return { supplierId, materialId, cusum: 0, trips: 0, sumXSinceReset: 0, nSinceReset: 0, lastAlarmAt: null };
}

/** Один шаг CUSUM; возвращает тревогу, если порог превышен (состояние при этом обнуляется). */
function cusumStep(state: SupplierStatsRow, x: number, at: number): CusumAlarm | null {
  const z = Math.max(-CUSUM.zLimit, Math.min(CUSUM.zLimit, (x - CUSUM.mu0) / CUSUM.sigma));
  state.cusum = Math.max(0, state.cusum + z - CUSUM.k);
  state.trips += 1;
  if (state.cusum > CUSUM.h) {
    const alarm: CusumAlarm = {
      supplierId: state.supplierId,
      materialId: state.materialId,
      at,
      shift: (state.sumXSinceReset + x) / (state.nSinceReset + 1),
      trips: state.nSinceReset + 1,
    };
    Object.assign(state, { cusum: 0, sumXSinceReset: 0, nSinceReset: 0, lastAlarmAt: at });
    return alarm;
  }
  if (state.cusum === 0) {
    state.sumXSinceReset = 0;
    state.nSinceReset = 0;
  } else {
    state.sumXSinceReset += x;
    state.nSinceReset += 1;
  }
  return null;
}

export function computeSupplierStats(weighed: readonly WeighedVisit[]): SupplierStatsResult {
  const states = new Map<string, SupplierStatsRow>();
  for (const s of SUPPLIERS) {
    if (s.kind === 'supplier') states.set(s.id, emptyStats(s.id, s.materialId));
  }
  const alarms: CusumAlarm[] = [];
  const ordered = weighed
    .filter((w) => w.plan.material.direction === 'inbound')
    .sort((a, b) => a.weigh2At - b.weigh2At);
  for (const { plan, weights, weigh2At } of ordered) {
    const state = states.get(plan.supplier.id);
    if (!state) continue;
    const alarm = cusumStep(state, weights.diffKg / weights.declaredKg, weigh2At);
    if (alarm) alarms.push(alarm);
  }
  return { rows: [...states.values()], alarms };
}

export interface DriverStats {
  trips: number;
  onTimeTrips: number;
  streak: number;
  noShows30d: number;
  rating: number;
  /** Сколько рейсов с GPS обучали персональную поправку ETA. */
  etaBiasN: number;
}

/**
 * «Вовремя» — не опоздал позже окна + льготы (машины без записи никого не подвели).
 * Рейтинг — апостериорная надёжность с априорным Beta(8, 2), минус за неявки.
 */
export function computeDriverStats(plans: readonly VisitPlan[]): Map<string, DriverStats> {
  const byDriver = new Map<string, VisitPlan[]>();
  for (const plan of plans) {
    if (!plan.member || plan.outcome === 'cancelled') continue;
    const list = byDriver.get(plan.member.driver.id) ?? [];
    list.push(plan);
    byDriver.set(plan.member.driver.id, list);
  }

  const result = new Map<string, DriverStats>();
  for (const [driverId, list] of byDriver) {
    list.sort((a, b) => planAnchor(a) - planAnchor(b));
    const served = list.filter((p) => p.outcome === 'served');
    const onTime = served.filter((p) => p.arrival !== 'late').length;
    const noShows = list.length - served.length;
    let streak = 0;
    for (let i = list.length - 1; i >= 0; i--) {
      const p = list[i]!;
      if (p.outcome !== 'served' || p.arrival === 'late') break;
      streak++;
    }
    const reliability = (onTime + 8) / (served.length + 10);
    const rating = Math.max(1, Math.min(5, 5 * reliability - 0.3 * noShows));
    result.set(driverId, {
      trips: served.length,
      onTimeTrips: onTime,
      streak,
      noShows30d: noShows,
      rating: Math.round(rating * 10) / 10,
      etaBiasN: served.filter((p) => p.channel === 'app').length,
    });
  }
  return result;
}
