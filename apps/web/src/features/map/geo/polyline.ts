/**
 * Полилиния с накопленной длиной: точка и курс на заданном расстоянии от начала,
 * проекция точки (GPS) на линию и вырезание участка. На этом построено движение машин
 * по маршруту и по дорогам завода — машина всегда на линии, углы не срезает.
 */
import { bearingDeg, distanceM, lerpLonLat, projectOnSegment, type LonLat } from './geodesy';

export interface Polyline {
  readonly points: readonly LonLat[];
  /** cum[i] — расстояние от начала до points[i], м. */
  readonly cum: readonly number[];
  readonly length: number;
}

/** Точки ближе этого считаем одной (повторы ломают курс на нулевом отрезке). */
const SAME_POINT_M = 0.05;

/**
 * keepDuplicates — не выбрасывать совпадающие точки: нужно, когда индексы точек
 * должны совпадать с индексами вершин графа.
 */
export function makePolyline(input: readonly LonLat[], keepDuplicates = false): Polyline {
  const points: LonLat[] = [];
  const cum: number[] = [];
  let total = 0;
  for (const p of input) {
    const prev = points[points.length - 1];
    if (prev) {
      const d = distanceM(prev, p);
      if (d < SAME_POINT_M && !keepDuplicates) continue;
      total += d;
    }
    points.push(p);
    cum.push(total);
  }
  return { points, cum, length: total };
}

/** Индекс отрезка [i, i+1], на котором лежит расстояние s (двоичный поиск). */
function segmentAt(pl: Polyline, s: number): number {
  let lo = 0;
  let hi = pl.points.length - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (pl.cum[mid]! <= s) lo = mid;
    else hi = mid;
  }
  return lo;
}

export interface PolylinePoint {
  readonly at: LonLat;
  /** Курс движения по линии в этой точке, градусы от севера. */
  readonly heading: number;
  /** Номер отрезка (начальной точки). */
  readonly segment: number;
}

/** Точка на расстоянии s от начала (s ограничивается длиной линии). */
export function pointAt(pl: Polyline, s: number): PolylinePoint {
  const n = pl.points.length;
  if (n === 0) return { at: [0, 0], heading: 0, segment: 0 };
  if (n === 1) return { at: pl.points[0]!, heading: 0, segment: 0 };
  const d = Math.min(pl.length, Math.max(0, s));
  const i = segmentAt(pl, d);
  const a = pl.points[i]!;
  const b = pl.points[i + 1]!;
  const segLen = pl.cum[i + 1]! - pl.cum[i]!;
  const t = segLen > 0 ? (d - pl.cum[i]!) / segLen : 0;
  return { at: lerpLonLat(a, b, t), heading: bearingDeg(a, b), segment: i };
}

export interface PolylineProjection {
  /** Расстояние от начала линии до ближайшей точки, м. */
  readonly distance: number;
  /** Насколько точка в стороне от линии, м. */
  readonly offsetM: number;
  readonly at: LonLat;
  readonly segment: number;
}

/**
 * Ближайшая точка линии к p. fromSegment/toSegment ограничивают поиск (например, «только впереди»).
 * При равных расстояниях выигрывает более ранняя точка — машина «встаёт» у первого подходящего места.
 */
export function projectOnPolyline(pl: Polyline, p: LonLat, fromSegment = 0, toSegment = pl.points.length - 2): PolylineProjection {
  let best: PolylineProjection = { distance: 0, offsetM: Number.POSITIVE_INFINITY, at: pl.points[0] ?? p, segment: 0 };
  if (pl.points.length === 1) return { distance: 0, offsetM: distanceM(p, pl.points[0]!), at: pl.points[0]!, segment: 0 };
  for (let i = Math.max(0, fromSegment); i <= Math.min(toSegment, pl.points.length - 2); i++) {
    const a = pl.points[i]!;
    const b = pl.points[i + 1]!;
    const proj = projectOnSegment(p, a, b);
    if (proj.distanceM < best.offsetM - 1e-6) {
      best = { distance: pl.cum[i]! + proj.t * (pl.cum[i + 1]! - pl.cum[i]!), offsetM: proj.distanceM, at: proj.at, segment: i };
    }
  }
  return best;
}

/** Участок линии между расстояниями from и to (from > to — участок в обратном направлении). */
export function slicePolyline(pl: Polyline, from: number, to: number): LonLat[] {
  if (pl.points.length === 0) return [];
  const reverse = from > to;
  const lo = Math.max(0, Math.min(from, to));
  const hi = Math.min(pl.length, Math.max(from, to));
  const out: LonLat[] = [pointAt(pl, lo).at];
  for (let i = 0; i < pl.points.length; i++) {
    const c = pl.cum[i]!;
    if (c > lo && c < hi) out.push(pl.points[i]!);
  }
  out.push(pointAt(pl, hi).at);
  return reverse ? out.reverse() : out;
}
