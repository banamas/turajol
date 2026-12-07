/** Геометрия для отправки геолокации: расстояние между точками и скорость между двумя замерами. */

export interface GeoFix {
  lat: number;
  lon: number;
  /** Реальное время замера (Date.now()-шкала), мс. */
  at: number;
}

const EARTH_RADIUS_M = 6_371_000;

const toRad = (deg: number) => (deg * Math.PI) / 180;

/** Расстояние по большому кругу (формула гаверсинуса), м. */
export function distanceM(a: Pick<GeoFix, 'lat' | 'lon'>, b: Pick<GeoFix, 'lat' | 'lon'>): number {
  const dLat = toRad(b.lat - a.lat);
  const dLon = toRad(b.lon - a.lon);
  const h =
    Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLon / 2) ** 2;
  return 2 * EARTH_RADIUS_M * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** Скорость между двумя замерами, км/ч; null — замеры слишком близки по времени, чтобы им верить. */
export function speedBetweenKmh(prev: GeoFix, next: GeoFix): number | null {
  const seconds = (next.at - prev.at) / 1000;
  if (seconds < 2) return null;
  return (distanceM(prev, next) / seconds) * 3.6;
}

/** Отправляем геолокацию не чаще раза в минуту — или раньше, если машина проехала 300 м (но не чаще раза в 15 с). */
export const PING_INTERVAL_MS = 60_000;
export const PING_DISTANCE_M = 300;
export const PING_MIN_GAP_MS = 15_000;

/** Нужно ли отправлять новую точку: экономим трафик (< 1 МБ в день) и батарею бюджетного телефона. */
export function shouldSendPing(lastSent: GeoFix | null, next: GeoFix): boolean {
  if (lastSent === null) return true;
  const elapsed = next.at - lastSent.at;
  if (elapsed >= PING_INTERVAL_MS) return true;
  return elapsed >= PING_MIN_GAP_MS && distanceM(lastSent, next) >= PING_DISTANCE_M;
}
