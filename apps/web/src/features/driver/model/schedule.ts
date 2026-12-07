/**
 * Время в жизни водителя: когда разрешено собирать геолокацию, когда включать ночную тему,
 * какие дни показывать в записи. Всё — по часам завода, а не телефона.
 */
import { DAY, HOUR, localDateKey, toLocalParts, type VisitDTO, type VisitStatus } from '@tz/shared';

/** Геолокацию собираем не раньше чем за 3 ч до окна и до выезда с завода (docs/PRODUCT.md §8). */
export const GPS_LEAD_MS = 3 * HOUR;

const TRACKED_STATUSES: ReadonlySet<VisitStatus> = new Set([
  'en_route',
  'arrived',
  'called',
  'at_gate',
  'weigh_in',
  'processing',
  'weigh_out',
  'hold',
]);

export function isWithinGpsWindow(visit: Pick<VisitDTO, 'status' | 'slotStart'>, now: number): boolean {
  if (TRACKED_STATUSES.has(visit.status)) return true;
  return visit.status === 'booked' && visit.slotStart !== null && visit.slotStart - now <= GPS_LEAD_MS;
}

/** Ночь по заводу: 19:00–07:00. На стоянке ночью яркий белый экран слепит и мешает спать. */
export const NIGHT_FROM_HOUR = 19;
export const NIGHT_TO_HOUR = 7;

export function isNightAt(ms: number, utcOffsetMin: number): boolean {
  const { hour } = toLocalParts(ms, utcOffsetMin);
  return hour >= NIGHT_FROM_HOUR || hour < NIGHT_TO_HOUR;
}

export const BOOKING_DAYS = ['today', 'tomorrow'] as const;
export type BookingDay = (typeof BOOKING_DAYS)[number];

export function isBookingDay(value: string | null): value is BookingDay {
  return value === 'today' || value === 'tomorrow';
}

/** Ключ дня 'YYYY-MM-DD' (пояс завода) для «Сегодня» / «Завтра». */
export function bookingDateKey(day: BookingDay, now: number, utcOffsetMin: number): string {
  return localDateKey(day === 'today' ? now : now + DAY, utcOffsetMin);
}

/** «Сегодня» или «Завтра» для момента ms; null — другой день. */
export function bookingDayOf(ms: number, now: number, utcOffsetMin: number): BookingDay | null {
  const key = localDateKey(ms, utcOffsetMin);
  return BOOKING_DAYS.find((day) => bookingDateKey(day, now, utcOffsetMin) === key) ?? null;
}
