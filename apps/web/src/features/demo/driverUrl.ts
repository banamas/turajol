/**
 * Адрес приложения водителя для QR на пульте и на экране жюри. Телефон жюри не откроет «localhost»,
 * поэтому берём адрес в локальной сети: текущий, если страница уже открыта по нему, иначе — найденный
 * сервером (bootstrap.lanUrls, полные адреса вида http://192.168.1.10:8080).
 */
const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]']);

/**
 * Приложение водителя для ведущего (ссылка на пульте): ?demo=1 включает раздел «Для показа» в профиле
 * (features/driver/lib/presenter). В QR для жюри — обычный /driver (driverAppUrl), без этого раздела.
 */
export const PRESENTER_DRIVER_PATH = '/driver?demo=1';

export function driverAppUrl(
  lanUrls: readonly string[],
  location: Pick<Location, 'origin' | 'hostname'>,
): string {
  const base = LOCAL_HOSTS.has(location.hostname) ? (lanUrls[0] ?? location.origin) : location.origin;
  return `${base.replace(/\/+$/, '')}/driver`;
}
