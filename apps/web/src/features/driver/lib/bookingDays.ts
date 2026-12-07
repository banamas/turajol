/**
 * Дни записи — чипами «Сегодня / Завтра / пт, 27 ноября»: на три дня вперёд (дальше план завода
 * и прогноз ожидания ненадёжны). День в адресе — ключ 'YYYY-MM-DD' (старые адреса с 'today' /
 * 'tomorrow' тоже понимаем). Всё — по часам завода, а не телефона.
 */
import { DAY, localDateKey, startOfLocalDay, toLocalParts } from '@tz/shared';
import type { TFunction } from '@/lib/i18n';

/** Сколько дней показываем чипами: сегодня, завтра, послезавтра. */
export const BOOKING_DAY_COUNT = 3;

const WEEKDAYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'] as const;
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'] as const;

export interface BookingDayOption {
  /** 'YYYY-MM-DD' по заводу. */
  readonly key: string;
  /** 0 — сегодня, 1 — завтра, 2 — послезавтра. */
  readonly offset: number;
  /** Полдень этого дня — для подписей (без риска попасть на соседние сутки). */
  readonly at: number;
}

export function bookingDayOptions(now: number, utcOffsetMin: number): BookingDayOption[] {
  return Array.from({ length: BOOKING_DAY_COUNT }, (_, offset) => {
    const at = now + offset * DAY;
    return { key: localDateKey(at, utcOffsetMin), offset, at };
  });
}

/** День, в который попадает момент ms (окно записи), — для подписи «Завтра, 26 ноября». */
export function dayOptionAt(ms: number, now: number, utcOffsetMin: number): BookingDayOption {
  const offset = Math.round((startOfLocalDay(ms, utcOffsetMin) - startOfLocalDay(now, utcOffsetMin)) / DAY);
  return { key: localDateKey(ms, utcOffsetMin), offset, at: ms };
}

/** День из адреса: 'today' / 'tomorrow' / ключ даты из ближайших трёх дней; иначе — сегодня. */
export function resolveBookingDay(param: string | null, now: number, utcOffsetMin: number): BookingDayOption {
  const options = bookingDayOptions(now, utcOffsetMin);
  const today = options[0]!;
  if (param === 'tomorrow') return options[1] ?? today;
  return options.find((option) => option.key === param) ?? today;
}

/** Верхняя строка чипа: «Сегодня», «Завтра», «Пт». */
export function dayChipTitle(option: BookingDayOption, t: TFunction, utcOffsetMin: number): string {
  if (option.offset === 0) return t('driver.booking.today');
  if (option.offset === 1) return t('driver.booking.tomorrow');
  const { weekday } = toLocalParts(option.at, utcOffsetMin);
  return t(`driver.booking.weekdayShort.${WEEKDAYS[weekday] ?? 'mon'}`);
}

/** Нижняя строка чипа: «25 ноября» (en: «November 25»). Названия — из словаря, не из Intl. */
export function dayChipDate(ms: number, t: TFunction, utcOffsetMin: number): string {
  const { day, month } = toLocalParts(ms, utcOffsetMin);
  return t('driver.booking.chipDate', {
    day: String(day),
    month: t(`driver.calendar.month.${MONTHS[month - 1] ?? 'jan'}`),
  });
}

/** «Сегодня, 25 ноября» — для сводки внизу и билета. */
export function dayLabel(option: BookingDayOption, t: TFunction, utcOffsetMin: number): string {
  return `${dayChipTitle(option, t, utcOffsetMin)}, ${dayChipDate(option.at, t, utcOffsetMin)}`;
}
