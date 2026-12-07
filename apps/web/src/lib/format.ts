/**
 * Форматирование для людей — всё в часовом поясе завода (settings.utcOffsetMin), а не телефона:
 * телефон водителя может быть настроен как угодно. В компонентах — через useFormat().
 *
 *   f.time(ms)            → «09:45»
 *   f.window(a, b)        → «10:30–11:00»
 *   f.dayLabel(ms, now)   → «сегодня» / «завтра» / «29.11.2026»
 *   f.duration(ms)        → «1 ч 11 мин» / «1 сағ 11 мин» / «1 h 11 min»
 *   f.relative(ms, now)   → «через 40 мин» / «40 мин назад» / «сейчас»
 *   f.kg(24850)           → «24 850 кг»
 *   f.tonnes(1250)        → «1 250 т»
 *   f.kzt(1250000)        → «1 250 000 ₸»
 *   f.percent(85)         → «85 %» (аргумент — проценты, 0..100)
 */
import {
  DAY,
  formatDate,
  formatHm,
  formatHms,
  formatPhone,
  formatPlate,
  localDateKey,
  MINUTE,
  splitDuration,
  toLocalParts,
  type Lang,
} from '@tz/shared';
import { INTL_LOCALE, localized, type TFunction } from './i18n';
import { numberLocale } from './i18n/translate';

/** Казахстан с 01.03.2024 — единый UTC+5; используется, только пока настройки завода не загружены. */
export const DEFAULT_UTC_OFFSET_MIN = 300;

const NBSP = ' ';

export interface FormatterConfig {
  lang: Lang;
  utcOffsetMin: number;
  t: TFunction;
}

export interface Formatter {
  readonly lang: Lang;
  readonly utcOffsetMin: number;
  time(ms: number): string;
  timeWithSeconds(ms: number): string;
  date(ms: number): string;
  /** «29.11» */
  dateShort(ms: number): string;
  dayLabel(ms: number, now: number): string;
  /** «сегодня, 09:45» */
  dateTime(ms: number, now: number): string;
  window(startMs: number, endMs: number): string;
  duration(ms: number): string;
  minutes(minutes: number): string;
  relative(ms: number, now: number): string;
  number(value: number, maxFractionDigits?: number): string;
  kg(kg: number): string;
  /** «+150 кг» / «−150 кг» */
  kgSigned(kg: number): string;
  tonnes(tonnes: number, maxFractionDigits?: number): string;
  /** 24850 кг → «24,9 т» */
  kgAsTonnes(kg: number, maxFractionDigits?: number): string;
  kzt(amount: number): string;
  /** «1,3 млн ₸» — для крупных сумм в отчётах. */
  kztCompact(amount: number): string;
  percent(pct: number, maxFractionDigits?: number): string;
  percentSigned(pct: number, maxFractionDigits?: number): string;
  plate(plate: string): string;
  phone(phone: string): string;
  text(text: Readonly<Record<Lang, string>>): string;
}

export function createFormatter({ lang, utcOffsetMin, t }: FormatterConfig): Formatter {
  const locale = numberLocale(INTL_LOCALE[lang]);
  const numberFormats = new Map<string, Intl.NumberFormat>();
  const numberFormat = (options: Intl.NumberFormatOptions): Intl.NumberFormat => {
    const cacheKey = JSON.stringify(options);
    let format = numberFormats.get(cacheKey);
    if (!format) {
      format = new Intl.NumberFormat(locale, options);
      numberFormats.set(cacheKey, format);
    }
    return format;
  };
  const withUnit = (value: string, unit: string) => `${value}${NBSP}${unit}`;

  const time = (ms: number) => formatHm(ms, utcOffsetMin);
  const date = (ms: number) => formatDate(ms, utcOffsetMin);

  const dayLabel = (ms: number, now: number): string => {
    const key = localDateKey(ms, utcOffsetMin);
    if (key === localDateKey(now, utcOffsetMin)) return t('common.day.today');
    if (key === localDateKey(now + DAY, utcOffsetMin)) return t('common.day.tomorrow');
    if (key === localDateKey(now - DAY, utcOffsetMin)) return t('common.day.yesterday');
    return date(ms);
  };

  const duration = (ms: number): string => {
    if (ms > 0 && ms < MINUTE / 2) return t('common.duration.lessThanMinute');
    const { h, m } = splitDuration(ms);
    if (h === 0) return t('common.duration.m', { m });
    if (m === 0) return t('common.duration.h', { h });
    return t('common.duration.hm', { h, m });
  };

  const number = (value: number, maxFractionDigits = 0) =>
    numberFormat({ maximumFractionDigits: maxFractionDigits }).format(value);

  const tonnes = (value: number, maxFractionDigits = 0) =>
    withUnit(number(value, maxFractionDigits), t('common.units.t'));

  return {
    lang,
    utcOffsetMin,
    time,
    timeWithSeconds: (ms) => formatHms(ms, utcOffsetMin),
    date,
    dateShort: (ms) => {
      const p = toLocalParts(ms, utcOffsetMin);
      return `${String(p.day).padStart(2, '0')}.${String(p.month).padStart(2, '0')}`;
    },
    dayLabel,
    dateTime: (ms, now) => t('common.day.at', { day: dayLabel(ms, now), time: time(ms) }),
    window: (startMs, endMs) => `${time(startMs)}–${time(endMs)}`,
    duration,
    minutes: (minutes) => duration(minutes * MINUTE),
    relative: (ms, now) => {
      const diff = ms - now;
      if (Math.abs(diff) < MINUTE) return t('common.relative.now');
      return diff > 0
        ? t('common.relative.in', { duration: duration(diff) })
        : t('common.relative.ago', { duration: duration(-diff) });
    },
    number,
    kg: (kg) => withUnit(number(Math.round(kg)), t('common.units.kg')),
    kgSigned: (kg) =>
      withUnit(numberFormat({ maximumFractionDigits: 0, signDisplay: 'exceptZero' }).format(Math.round(kg)), t('common.units.kg')),
    tonnes,
    kgAsTonnes: (kg, maxFractionDigits = 1) => tonnes(kg / 1000, maxFractionDigits),
    kzt: (amount) => withUnit(number(Math.round(amount)), t('common.units.kzt')),
    kztCompact: (amount) =>
      withUnit(numberFormat({ notation: 'compact', maximumFractionDigits: 1 }).format(amount), t('common.units.kzt')),
    percent: (pct, maxFractionDigits = 0) =>
      numberFormat({ style: 'percent', maximumFractionDigits: maxFractionDigits }).format(pct / 100),
    percentSigned: (pct, maxFractionDigits = 1) =>
      numberFormat({ style: 'percent', maximumFractionDigits: maxFractionDigits, signDisplay: 'exceptZero' }).format(
        pct / 100,
      ),
    plate: formatPlate,
    phone: formatPhone,
    text: (text) => localized(text, lang),
  };
}
