/**
 * Прогноз склада (research 4). Сырьё: E[S(t)] = S₀ + Σ p_j(t)·q_j − c·t, где p_j(t) — вероятность,
 * что машина j приедет к t: на территории — 1, в пути — логнормальный ETA, записана — p_show·P(к окну).
 * Дисперсия Σ p(1 − p)q² даёт пессимистичный запас P10; первый момент P10 < минимума — «время до минимума».
 * Продукция (цемент) — зеркально: силос наполняется выпуском, машины вывоза его разгружают; риск — переполнение (P90).
 *
 * Срочность U = clamp((48 − τ)/40, 0, 1), τ — часов до проблемы. U поднимает приоритет машинам
 * с этим материалом (окна, ожидание, вызов), но никогда не нарушает F1.
 */
import type { Direction, StockForecastDTO, StockStatus } from '@tz/shared';
import { HOUR, MINUTE } from '@tz/shared';
import { DEFAULT_PARAMS, type StockParams } from './params';
import { clamp, lognormalCdf, normalCdf } from './stats';

export interface StockMaterial {
  readonly direction: Direction;
  readonly stockT: number;
  readonly capacityT: number;
  readonly minStockT: number;
  /** Расход (сырьё) или выпуск (продукция) в сутки, т. */
  readonly ratePerDayT: number;
}

/** Ожидаемая машина с этим материалом. */
export type ExpectedTruck =
  | { readonly kind: 'on_site'; readonly qT: number }
  /** В пути: логнормальный прогноз с медианой etaAt и σ логарифма времени в пути. */
  | { readonly kind: 'en_route'; readonly qT: number; readonly etaAt: number; readonly sigma: number }
  /** Записана, не выехала: приедет около середины окна с вероятностью pShow. */
  | {
      readonly kind: 'booked';
      readonly qT: number;
      readonly slotStart: number;
      readonly slotEnd: number;
      readonly pShow: number;
    };

export interface StockForecastInput {
  readonly materialId: string;
  readonly material: StockMaterial;
  readonly trucks: readonly ExpectedTruck[];
  readonly now: number;
}

export interface StockForecast extends StockForecastDTO {
  /** Пессимистичная граница по тем же моментам: P10 для сырья, P90 для продукции. */
  readonly boundPoints: readonly { at: number; stockT: number }[];
}

function arrivalProbability(truck: ExpectedTruck, now: number, t: number, p: StockParams): number {
  switch (truck.kind) {
    case 'on_site':
      return 1;
    case 'en_route': {
      const medianS = Math.max(60, (truck.etaAt - now) / 1000);
      return lognormalCdf((t - now) / 1000, medianS, Math.max(truck.sigma, 1e-6));
    }
    case 'booked': {
      const mid = (truck.slotStart + truck.slotEnd) / 2;
      return truck.pShow * normalCdf((t - mid) / (p.bookedSigmaMin * MINUTE));
    }
  }
}

/** U = clamp((zeroH − τ)/(zeroH − fullH), 0, 1); τ = ∞ — срочности нет. */
export function stockUrgency(hoursToProblem: number | null, p: StockParams = DEFAULT_PARAMS.stock): number {
  if (hoursToProblem === null || !Number.isFinite(hoursToProblem)) return 0;
  return clamp((p.urgencyZeroH - hoursToProblem) / (p.urgencyZeroH - p.urgencyFullH), 0, 1);
}

export function stockStatus(
  urgency: number,
  belowLimitNow: boolean,
  p: StockParams = DEFAULT_PARAMS.stock,
): StockStatus {
  if (belowLimitNow || urgency >= p.criticalU) return 'critical';
  if (urgency >= p.riskU) return 'risk';
  if (urgency > 0) return 'watch';
  return 'ok';
}

const round1 = (x: number) => Math.round(x * 10) / 10;

/** «Запаса хватит надолго»: при нулевом расходе сутки не считаются (DTO требует число). */
const NO_LIMIT_COVER_DAYS = 999;

export function forecastStock(
  input: StockForecastInput,
  p: StockParams = DEFAULT_PARAMS.stock,
): StockForecast {
  const m = input.material;
  const inbound = m.direction === 'inbound';
  const ratePerHourT = m.ratePerDayT / 24;
  const steps = Math.round((p.horizonH * 60) / p.stepMin);
  // Сырьё убывает расходом и растёт привозом; продукция растёт выпуском и убывает вывозом.
  const flowSign = inbound ? 1 : -1;

  const points: { at: number; stockT: number }[] = [];
  const boundPoints: { at: number; stockT: number }[] = [];
  let hoursToProblem: number | null = null;
  let deliveriesT = 0;
  for (let i = 0; i <= steps; i++) {
    const t = input.now + i * p.stepMin * MINUTE;
    const hours = (t - input.now) / HOUR;
    let expected = 0;
    let variance = 0;
    for (const truck of input.trucks) {
      const prob = arrivalProbability(truck, input.now, t, p);
      expected += prob * truck.qT;
      variance += prob * (1 - prob) * truck.qT * truck.qT;
    }
    deliveriesT = expected;
    const e = m.stockT + flowSign * expected - flowSign * ratePerHourT * hours;
    const spread = p.z * Math.sqrt(variance);
    const bound = inbound ? e - spread : e + spread;
    points.push({ at: t, stockT: round1(Math.max(0, e)) });
    boundPoints.push({ at: t, stockT: round1(Math.max(0, bound)) });
    const problem = inbound ? bound < m.minStockT : bound >= m.capacityT;
    if (hoursToProblem === null && problem) hoursToProblem = hours;
  }

  // За горизонтом прогноза машин не знаем: продлеваем последнюю границу чистым расходом/выпуском.
  const lastBound = boundPoints[boundPoints.length - 1]?.stockT ?? m.stockT;
  const headroom = inbound ? lastBound - m.minStockT : m.capacityT - lastBound;
  const tau =
    hoursToProblem ??
    (ratePerHourT > 0 ? p.horizonH + Math.max(0, headroom) / ratePerHourT : Number.POSITIVE_INFINITY);

  const fill = m.capacityT > 0 ? m.stockT / m.capacityT : 0;
  const urgency = inbound
    ? stockUrgency(tau, p)
    : Math.max(stockUrgency(tau, p), fill >= p.siloFullPct ? p.siloUrgencyFloor : 0);
  const belowLimitNow = inbound ? m.stockT < m.minStockT : m.stockT >= m.capacityT;
  // Сырьё: на сколько суток хватит запаса; продукция: на сколько суток хватит свободного места в силосах.
  const coverDays =
    m.ratePerDayT > 0
      ? (inbound ? m.stockT : Math.max(0, m.capacityT - m.stockT)) / m.ratePerDayT
      : NO_LIMIT_COVER_DAYS;

  return {
    materialId: input.materialId,
    points,
    boundPoints,
    expectedDeliveriesT: round1(deliveriesT),
    hoursToMin: inbound && hoursToProblem !== null ? round1(hoursToProblem) : null,
    hoursToFull: !inbound && hoursToProblem !== null ? round1(hoursToProblem) : null,
    coverDays: Math.min(NO_LIMIT_COVER_DAYS, round1(coverDays)),
    urgency: Math.round(urgency * 100) / 100,
    status: stockStatus(urgency, belowLimitNow, p),
  };
}
