/**
 * Дата словами — «среда, 25 ноября» / «25 қараша, сәрсенбі»: водителю привычнее день недели и месяц,
 * чем «25.11». Названия — из словаря (driver.calendar), а не из Intl: в части браузеров и WebView
 * нет казахских данных, и вместо «қараша» выходит «M11». Дата — по часам завода, а не телефона.
 */
import { toLocalParts } from '@tz/shared';
import type { TFunction } from '@/lib/i18n';

const WEEKDAYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'] as const;
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'] as const;

export function longDate(ms: number, t: TFunction, utcOffsetMin: number): string {
  const { day, month, weekday } = toLocalParts(ms, utcOffsetMin);
  return t('driver.calendar.date', {
    day: String(day),
    month: t(`driver.calendar.month.${MONTHS[month - 1] ?? 'jan'}`),
    weekday: t(`driver.calendar.weekday.${WEEKDAYS[weekday] ?? 'mon'}`),
  });
}
