/**
 * География маршрутов: расстояния, подготовка полилинии, проекция GPS-точки на маршрут
 * и обратная операция — точка на заданном расстоянии вдоль маршрута (ею двигает машины симулятор).
 *
 * Проекция считается в локальной равнопромежуточной проекции вокруг GPS-точки
 * (x = R·Δλ·cos φ₀, y = R·Δφ) — на отрезках маршрута в единицы километров ошибка пренебрежима.
 */

export interface GeoPoint {
  readonly lat: number;
  readonly lon: number;
}

/** Формат хранения маршрута в БД и DTO: [lat, lon]. */
export type LatLonTuple = readonly [number, number];

/** Средний радиус Земли (IUGG), м. */
const EARTH_RADIUS_M = 6_371_008.8;
const DEG = Math.PI / 180;

export function haversineM(a: GeoPoint, b: GeoPoint): number {
  const dLat = (b.lat - a.lat) * DEG;
  const dLon = (b.lon - a.lon) * DEG;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * DEG) * Math.cos(b.lat * DEG) * Math.sin(dLon / 2) ** 2;
  return 2 * EARTH_RADIUS_M * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** Начальный азимут из a в b, градусы 0..360 (0 — север, 90 — восток). */
export function bearingDeg(a: GeoPoint, b: GeoPoint): number {
  const phi1 = a.lat * DEG;
  const phi2 = b.lat * DEG;
  const dLambda = (b.lon - a.lon) * DEG;
  const y = Math.sin(dLambda) * Math.cos(phi2);
  const x = Math.cos(phi1) * Math.sin(phi2) - Math.sin(phi1) * Math.cos(phi2) * Math.cos(dLambda);
  const deg = Math.atan2(y, x) / DEG;
  return (deg + 360) % 360;
}

/** Полилиния с накопленными расстояниями — готовится один раз на маршрут. */
export interface PreparedPolyline {
  readonly points: readonly GeoPoint[];
  /** cumM[i] — расстояние вдоль маршрута от начала до points[i], м. */
  readonly cumM: readonly number[];
  readonly totalM: number;
}

export function preparePolyline(latLon: readonly LatLonTuple[]): PreparedPolyline {
  if (latLon.length === 0) throw new RangeError('preparePolyline: empty polyline');
  const points = latLon.map(([lat, lon]) => ({ lat, lon }));
  const cumM = [0];
  for (let i = 1; i < points.length; i++) {
    cumM.push(cumM[i - 1]! + haversineM(points[i - 1]!, points[i]!));
  }
  return { points, cumM, totalM: cumM[cumM.length - 1]! };
}

function segmentCount(line: PreparedPolyline): number {
  return Math.max(0, line.points.length - 1);
}

export interface PolylineProjection {
  /** Индекс сегмента [points[i], points[i+1]]. */
  readonly segmentIdx: number;
  /** Положение на сегменте 0..1. */
  readonly t: number;
  /** Пройдено вдоль маршрута, м. */
  readonly alongM: number;
  /** Осталось до конца маршрута, м. */
  readonly remainingM: number;
  /** Боковое смещение точки от маршрута, м. */
  readonly lateralM: number;
  /** Ближайшая точка на маршруте. */
  readonly point: GeoPoint;
}

export interface SearchWindow {
  readonly back: number;
  readonly ahead: number;
}

/**
 * Проекция точки на полилинию. Если известен прошлый сегмент (lastIdx), ищем только в окне
 * [lastIdx − back, lastIdx + ahead] — так пинг не «перескакивает» на встречную полосу
 * или на соседнюю петлю дороги. Без lastIdx просматривается весь маршрут.
 */
export function projectOntoPolyline(
  line: PreparedPolyline,
  p: GeoPoint,
  lastIdx: number | null = null,
  window: SearchWindow = { back: 5, ahead: 40 },
): PolylineProjection {
  const segments = segmentCount(line);
  if (segments === 0) {
    const only = line.points[0]!;
    return { segmentIdx: 0, t: 0, alongM: 0, remainingM: 0, lateralM: haversineM(p, only), point: only };
  }
  const from = lastIdx === null ? 0 : Math.max(0, lastIdx - window.back);
  const to = lastIdx === null ? segments - 1 : Math.min(segments - 1, lastIdx + window.ahead);
  const cosPhi = Math.cos(p.lat * DEG);
  const toLocal = (q: GeoPoint) => ({
    x: EARTH_RADIUS_M * (q.lon - p.lon) * DEG * cosPhi,
    y: EARTH_RADIUS_M * (q.lat - p.lat) * DEG,
  });

  let best = { idx: from, t: 0, dist2: Number.POSITIVE_INFINITY };
  for (let i = from; i <= to; i++) {
    const a = toLocal(line.points[i]!);
    const b = toLocal(line.points[i + 1]!);
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const len2 = dx * dx + dy * dy;
    // Точка p — начало локальных координат, поэтому (p − a)·(b − a) = −a·d.
    const t = len2 === 0 ? 0 : Math.min(1, Math.max(0, -(a.x * dx + a.y * dy) / len2));
    const px = a.x + t * dx;
    const py = a.y + t * dy;
    const dist2 = px * px + py * py;
    if (dist2 < best.dist2) best = { idx: i, t, dist2 };
  }

  const segStart = line.cumM[best.idx]!;
  const segLen = line.cumM[best.idx + 1]! - segStart;
  const alongM = segStart + best.t * segLen;
  const a = line.points[best.idx]!;
  const b = line.points[best.idx + 1]!;
  return {
    segmentIdx: best.idx,
    t: best.t,
    alongM,
    remainingM: Math.max(0, line.totalM - alongM),
    lateralM: Math.sqrt(best.dist2),
    point: { lat: a.lat + (b.lat - a.lat) * best.t, lon: a.lon + (b.lon - a.lon) * best.t },
  };
}

/** Сегмент, на котором лежит точка с данным пройденным расстоянием. */
export function segmentIndexAt(line: PreparedPolyline, distanceM: number): number {
  const segments = segmentCount(line);
  if (segments === 0) return 0;
  let lo = 0;
  let hi = segments - 1;
  // Ищем последний i, у которого cumM[i] ≤ distance (двоичный поиск).
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (line.cumM[mid]! <= distanceM) lo = mid;
    else hi = mid - 1;
  }
  return lo;
}

export interface PointOnRoute extends GeoPoint {
  /** Направление движения на этом участке, градусы 0..360. */
  readonly bearingDeg: number;
}

/** Точка на расстоянии distanceM от начала маршрута (с ограничением концами). */
export function pointAlongPolyline(line: PreparedPolyline, distanceM: number): PointOnRoute {
  const segments = segmentCount(line);
  if (segments === 0) return { ...line.points[0]!, bearingDeg: 0 };
  const d = Math.min(line.totalM, Math.max(0, distanceM));
  const i = segmentIndexAt(line, d);
  const a = line.points[i]!;
  const b = line.points[i + 1]!;
  const segStart = line.cumM[i]!;
  const segLen = line.cumM[i + 1]! - segStart;
  const f = segLen > 0 ? (d - segStart) / segLen : 0;
  return {
    lat: a.lat + (b.lat - a.lat) * f,
    lon: a.lon + (b.lon - a.lon) * f,
    bearingDeg: bearingDeg(a, b),
  };
}

/** Сколько ехать по маршруту от точки до его конца (ворот завода), м. */
export function distanceToEndM(
  line: PreparedPolyline,
  p: GeoPoint,
  lastIdx: number | null = null,
  window?: SearchWindow,
): number {
  return projectOntoPolyline(line, p, lastIdx, window).remainingM;
}
