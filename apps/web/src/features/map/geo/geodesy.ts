/**
 * Геодезия для карты: расстояния, азимуты и проекция точки на отрезок.
 *
 * Координаты — [долгота, широта] (порядок GeoJSON, как в SiteDTO). Расстояния — в метрах.
 * На масштабе завода и маршрутов (до сотен км) хватает сферы и локальной равнопромежуточной
 * проекции вокруг отрезка: ошибка — сантиметры, а считать надо 60 раз в секунду.
 */

/** [долгота, широта] */
export type LonLat = [number, number];

/** Средний радиус Земли (WGS 84), м. */
const EARTH_RADIUS_M = 6_371_008.8;
const DEG = Math.PI / 180;

/** Расстояние по большому кругу (гаверсинус), м. */
export function distanceM(a: LonLat, b: LonLat): number {
  const dLat = (b[1] - a[1]) * DEG;
  const dLon = (b[0] - a[0]) * DEG;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a[1] * DEG) * Math.cos(b[1] * DEG) * Math.sin(dLon / 2) ** 2;
  return 2 * EARTH_RADIUS_M * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** Начальный азимут из a в b: 0° — север, по часовой стрелке, 0…360. */
export function bearingDeg(a: LonLat, b: LonLat): number {
  const φ1 = a[1] * DEG;
  const φ2 = b[1] * DEG;
  const Δλ = (b[0] - a[0]) * DEG;
  const y = Math.sin(Δλ) * Math.cos(φ2);
  const x = Math.cos(φ1) * Math.sin(φ2) - Math.sin(φ1) * Math.cos(φ2) * Math.cos(Δλ);
  return normalizeDeg(Math.atan2(y, x) / DEG);
}

export function normalizeDeg(deg: number): number {
  const d = deg % 360;
  return d < 0 ? d + 360 : d;
}

/** Точка на доле t отрезка a→b (линейно в градусах — для отрезков до десятков км этого достаточно). */
export function lerpLonLat(a: LonLat, b: LonLat, t: number): LonLat {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
}

/** Сдвиг точки на заданное число метров по азимуту. */
export function offsetLonLat(p: LonLat, bearing: number, meters: number): LonLat {
  const north = Math.cos(bearing * DEG) * meters;
  const east = Math.sin(bearing * DEG) * meters;
  const mPerDegLat = EARTH_RADIUS_M * DEG;
  const mPerDegLon = mPerDegLat * Math.cos(p[1] * DEG);
  return [p[0] + east / mPerDegLon, p[1] + north / mPerDegLat];
}

export interface SegmentProjection {
  /** Доля отрезка 0…1, где лежит ближайшая точка. */
  readonly t: number;
  readonly at: LonLat;
  /** Расстояние от точки до отрезка, м. */
  readonly distanceM: number;
}

/** Ближайшая к p точка отрезка a→b (локальная плоская проекция вокруг a). */
export function projectOnSegment(p: LonLat, a: LonLat, b: LonLat): SegmentProjection {
  const kx = Math.cos(a[1] * DEG);
  const bx = (b[0] - a[0]) * kx;
  const by = b[1] - a[1];
  const px = (p[0] - a[0]) * kx;
  const py = p[1] - a[1];
  const len2 = bx * bx + by * by;
  const t = len2 === 0 ? 0 : Math.min(1, Math.max(0, (px * bx + py * by) / len2));
  const at = lerpLonLat(a, b, t);
  return { t, at, distanceM: distanceM(p, at) };
}

/** Метров в пикселе на широте lat при масштабе zoom (плитки MapLibre — 512 px). */
export function metersPerPixel(lat: number, zoom: number): number {
  return (2 * Math.PI * 6_378_137 * Math.cos(lat * DEG)) / (512 * 2 ** zoom);
}

/** Координаты «49,48951° с. ш.» — 5 знаков после запятой (≈1 м). */
export function formatCoordinate(value: number, positive: string, negative: string, locale: string): string {
  const text = new Intl.NumberFormat(locale, { minimumFractionDigits: 5, maximumFractionDigits: 5 }).format(Math.abs(value));
  return `${text}° ${value >= 0 ? positive : negative}`;
}
