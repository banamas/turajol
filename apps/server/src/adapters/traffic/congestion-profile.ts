/**
 * Детерминированный профиль пробок для симулятора (чистые функции).
 *
 * Суточная кривая — утренний и вечерний пики, обеденный подъём, свободная ночь.
 * У каждого маршрута свой «характер»: насколько он страдает от пиков (въезд в город —
 * сильно, степная дорога от карьера — слабо) и небольшая живая волна, чтобы коэффициент
 * не стоял на месте. Всё выводится из id маршрута — одинаково в каждом запуске демо.
 */
import { toLocalParts } from '@tz/shared';
import { hashUnit } from '../util/random';

export const TRAFFIC_FACTOR_MIN = 0.8;
export const TRAFFIC_FACTOR_MAX = 2.0;

/** Узлы суточного профиля: [минуты от полуночи по заводу, множитель времени в пути]. */
const DAILY_KNOTS: ReadonlyArray<readonly [minute: number, factor: number]> = [
  [0, 0.92],
  [360, 0.95],
  [450, 1.25],
  [510, 1.4],
  [570, 1.2],
  [660, 1.08],
  [780, 1.15],
  [900, 1.1],
  [1020, 1.3],
  [1110, 1.45],
  [1200, 1.15],
  [1320, 1.0],
  [1440, 0.92],
];

/** В выходные пики заметно слабее. */
const WEEKEND_PEAK_SCALE = 0.6;
const WAVE_AMPLITUDE = 0.03;
const WAVE_PERIOD_MIN = 47;

export function clampTrafficFactor(factor: number): number {
  return Math.min(TRAFFIC_FACTOR_MAX, Math.max(TRAFFIC_FACTOR_MIN, factor));
}

/** Базовый множитель по времени суток (линейная интерполяция узлов). */
export function dailyCongestion(minuteOfDay: number): number {
  for (let i = 1; i < DAILY_KNOTS.length; i++) {
    const [m1, f1] = DAILY_KNOTS[i]!;
    const [m0, f0] = DAILY_KNOTS[i - 1]!;
    if (minuteOfDay <= m1) return f0 + ((f1 - f0) * (minuteOfDay - m0)) / (m1 - m0);
  }
  return DAILY_KNOTS[DAILY_KNOTS.length - 1]![1];
}

/** Коэффициент пробок маршрута в момент atMs (до инцидентов). */
export function routeCongestion(routeId: string, atMs: number, utcOffsetMin: number): number {
  const local = toLocalParts(atMs, utcOffsetMin);
  const minute = local.hour * 60 + local.minute + local.second / 60;
  const weekend = local.weekday === 0 || local.weekday === 6;
  const peak = (dailyCongestion(minute) - 1) * (weekend ? WEEKEND_PEAK_SCALE : 1);
  const sensitivity = 0.5 + 0.8 * hashUnit(routeId);
  const phase = hashUnit(`${routeId}:wave`);
  const wave = WAVE_AMPLITUDE * Math.sin(2 * Math.PI * (minute / WAVE_PERIOD_MIN + phase));
  return clampTrafficFactor(1 + peak * sensitivity + wave);
}
