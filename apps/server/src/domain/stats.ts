/**
 * Статистические помощники домена: нормальное и логнормальное распределения, робастные оценки,
 * EMA и детерминированный генератор случайных чисел (seed и симулятор воспроизводят день по зерну).
 * Чистые функции: Math.random() не используется нигде в домене.
 */

export function clamp(x: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, x));
}

/** Округление до шага: roundTo(12_345, 20) = 12_340. */
export function roundTo(x: number, step: number): number {
  return Math.round(x / step) * step;
}

/**
 * Функция ошибок, приближение Абрамовица–Стиган 7.1.26 (|ε| ≤ 1.5·10⁻⁷).
 * Достаточно для вероятностей опоздания и квантилей запаса.
 */
export function erf(x: number): number {
  const sign = x < 0 ? -1 : 1;
  const ax = Math.abs(x);
  const t = 1 / (1 + 0.3275911 * ax);
  const poly =
    t * (0.254829592 + t * (-0.284496736 + t * (1.421413741 + t * (-1.453152027 + t * 1.061405429))));
  return sign * (1 - poly * Math.exp(-ax * ax));
}

/** Φ(x) — функция распределения стандартного нормального закона. */
export function normalCdf(x: number): number {
  return 0.5 * (1 + erf(x / Math.SQRT2));
}

// Коэффициенты рационального приближения Акклама для обратной Φ (|ε| < 1.2·10⁻⁹).
const ACKLAM_A = [
  -39.69683028665376, 220.9460984245205, -275.9285104469687, 138.357751867269, -30.66479806614716,
  2.506628277459239,
];
const ACKLAM_B = [
  -54.47609879822406, 161.5858368580409, -155.6989798598866, 66.80131188771972, -13.28068155288572,
];
const ACKLAM_C = [
  -0.007784894002430293, -0.3223964580411365, -2.400758277161838, -2.549732539343734, 4.374664141464968,
  2.938163982698783,
];
const ACKLAM_D = [0.007784695709041462, 0.3224671290700398, 2.445134137142996, 3.754408661907416];

function horner(coeffs: readonly number[], x: number): number {
  let acc = 0;
  for (const c of coeffs) acc = acc * x + c;
  return acc;
}

/** Φ⁻¹(p) — квантиль стандартного нормального закона, p ∈ (0, 1). */
export function normalQuantile(p: number): number {
  if (!(p > 0 && p < 1)) throw new RangeError(`normalQuantile: p must be in (0, 1), got ${p}`);
  const pLow = 0.02425;
  if (p < pLow) {
    const q = Math.sqrt(-2 * Math.log(p));
    return horner(ACKLAM_C, q) / (horner(ACKLAM_D, q) * q + 1);
  }
  if (p > 1 - pLow) {
    const q = Math.sqrt(-2 * Math.log(1 - p));
    return -horner(ACKLAM_C, q) / (horner(ACKLAM_D, q) * q + 1);
  }
  const q = p - 0.5;
  const r = q * q;
  return (horner(ACKLAM_A, r) * q) / (horner(ACKLAM_B, r) * r + 1);
}

/** Часто используемые квантили нормального закона. */
export const Z_P10 = -1.2815515655446004;
export const Z_P80 = 0.8416212335729143;
export const Z_P90 = 1.2815515655446004;

/** P(X ≤ x) для логнормального X с медианой median и σ логарифма sigma. */
export function lognormalCdf(x: number, median: number, sigma: number): number {
  if (x <= 0) return 0;
  if (sigma <= 0) return x >= median ? 1 : 0;
  return normalCdf((Math.log(x) - Math.log(median)) / sigma);
}

/** Квантиль логнормального закона: median·e^{σ·z}. */
export function lognormalQuantileZ(median: number, sigma: number, z: number): number {
  return median * Math.exp(sigma * z);
}

export function lognormalQuantile(median: number, sigma: number, p: number): number {
  return lognormalQuantileZ(median, sigma, normalQuantile(p));
}

export function mean(values: readonly number[]): number {
  if (values.length === 0) return Number.NaN;
  let s = 0;
  for (const v of values) s += v;
  return s / values.length;
}

/** Стандартное отклонение генеральной совокупности (окно весов — вся выборка). */
export function stdDev(values: readonly number[]): number {
  if (values.length === 0) return Number.NaN;
  const m = mean(values);
  let s = 0;
  for (const v of values) s += (v - m) ** 2;
  return Math.sqrt(s / values.length);
}

function sorted(values: readonly number[]): number[] {
  return [...values].sort((a, b) => a - b);
}

/** Квантиль с линейной интерполяцией (тип 7, как в Excel/NumPy по умолчанию). */
export function quantile(values: readonly number[], q: number): number {
  if (values.length === 0) return Number.NaN;
  const s = sorted(values);
  const pos = clamp(q, 0, 1) * (s.length - 1);
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  const a = s[lo]!;
  const b = s[hi]!;
  return a + (b - a) * (pos - lo);
}

export function median(values: readonly number[]): number {
  return quantile(values, 0.5);
}

/** Межквартильный размах. */
export function iqr(values: readonly number[]): number {
  return quantile(values, 0.75) - quantile(values, 0.25);
}

/** Медиана абсолютных отклонений от медианы (без масштабного множителя). */
export function mad(values: readonly number[]): number {
  if (values.length === 0) return Number.NaN;
  const m = median(values);
  return median(values.map((v) => Math.abs(v - m)));
}

/** Масштаб MAD до σ нормального закона. */
export const MAD_TO_SIGMA = 1.4826;

/** Робастная оценка σ: 1.4826·MAD. */
export function robustSigma(values: readonly number[]): number {
  return MAD_TO_SIGMA * mad(values);
}

/** Коэффициент EMA для неравномерных интервалов: 1 − e^{−dt/τ}. */
export function emaAlpha(dt: number, tau: number): number {
  return 1 - Math.exp(-Math.max(0, dt) / tau);
}

/** Шаг EMA; при отсутствии прошлого значения возвращает наблюдение. */
export function ema(prev: number | null, x: number, alpha: number): number {
  return prev === null ? x : alpha * x + (1 - alpha) * prev;
}

// ───────────────────────────── Детерминированный ГСЧ ─────────────────────────────

/** Генератор псевдослучайных чисел с методами, нужными симулятору и сиду. */
export interface Rng {
  /** Равномерно в [0, 1). */
  next(): number;
  /** Равномерно в [min, max). */
  uniform(min: number, max: number): number;
  /** Целое равномерно в [min, max] включительно. */
  int(min: number, max: number): number;
  normal(mean?: number, sd?: number): number;
  chance(p: number): boolean;
  pick<T>(items: readonly T[]): T;
  /** Новый перемешанный массив (исходный не меняется). */
  shuffle<T>(items: readonly T[]): T[];
}

/** mulberry32 — быстрый 32-битный генератор с хорошим распределением для симуляций. */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function createRng(seed: number): Rng {
  const next = mulberry32(seed);
  const rng: Rng = {
    next,
    uniform: (min, max) => min + (max - min) * next(),
    int: (min, max) => min + Math.floor(next() * (max - min + 1)),
    normal: (m = 0, sd = 1) => {
      // Бокс–Мюллер; 1 − u исключает log(0).
      const u = 1 - next();
      const v = next();
      return m + sd * Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
    },
    chance: (p) => next() < p,
    pick: <T>(items: readonly T[]): T => {
      if (items.length === 0) throw new RangeError('Rng.pick: empty list');
      return items[Math.floor(next() * items.length)]!;
    },
    shuffle: <T>(items: readonly T[]): T[] => {
      const out = [...items];
      for (let i = out.length - 1; i > 0; i--) {
        const j = Math.floor(next() * (i + 1));
        [out[i], out[j]] = [out[j]!, out[i]!];
      }
      return out;
    },
  };
  return rng;
}

/** Зерно из строки (FNV-1a): у каждой машины своя воспроизводимая случайность. */
export function hashSeed(text: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}
