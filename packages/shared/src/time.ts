/**
 * Время завода. Сервер и клиенты считают «местное время» через фиксированное
 * смещение settings.utcOffsetMin (Казахстан с 01.03.2024 — единый UTC+5),
 * а не через часовой пояс устройства: телефон водителя может быть настроен как угодно.
 */

export const MINUTE = 60_000;
export const HOUR = 60 * MINUTE;
export const DAY = 24 * HOUR;

export interface LocalParts {
  year: number;
  month: number; // 1..12
  day: number;
  hour: number;
  minute: number;
  second: number;
  weekday: number; // 0 = воскресенье
}

export function toLocalParts(ms: number, utcOffsetMin: number): LocalParts {
  const d = new Date(ms + utcOffsetMin * MINUTE);
  return {
    year: d.getUTCFullYear(),
    month: d.getUTCMonth() + 1,
    day: d.getUTCDate(),
    hour: d.getUTCHours(),
    minute: d.getUTCMinutes(),
    second: d.getUTCSeconds(),
    weekday: d.getUTCDay(),
  };
}

const pad = (n: number) => String(n).padStart(2, '0');

/** «09:45» */
export function formatHm(ms: number, utcOffsetMin: number): string {
  const p = toLocalParts(ms, utcOffsetMin);
  return `${pad(p.hour)}:${pad(p.minute)}`;
}

/** «09:45:07» */
export function formatHms(ms: number, utcOffsetMin: number): string {
  const p = toLocalParts(ms, utcOffsetMin);
  return `${pad(p.hour)}:${pad(p.minute)}:${pad(p.second)}`;
}

/** «2026-11-29» — ключ дня в поясе завода. */
export function localDateKey(ms: number, utcOffsetMin: number): string {
  const p = toLocalParts(ms, utcOffsetMin);
  return `${p.year}-${pad(p.month)}-${pad(p.day)}`;
}

/** «29.11.2026» */
export function formatDate(ms: number, utcOffsetMin: number): string {
  const p = toLocalParts(ms, utcOffsetMin);
  return `${pad(p.day)}.${pad(p.month)}.${p.year}`;
}

/** Начало местных суток (00:00 по заводу), мс UTC. */
export function startOfLocalDay(ms: number, utcOffsetMin: number): number {
  const shifted = ms + utcOffsetMin * MINUTE;
  return shifted - (((shifted % DAY) + DAY) % DAY) - utcOffsetMin * MINUTE;
}

/** 'YYYY-MM-DD' (пояс завода) → мс UTC начала этих суток. */
export function parseLocalDate(dateKey: string, utcOffsetMin: number): number {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateKey);
  if (!m) throw new Error(`Bad date key: ${dateKey}`);
  return Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])) - utcOffsetMin * MINUTE;
}

/** 'HH:MM' → минуты от полуночи. */
export function parseHm(hm: string): number {
  const m = /^(\d{1,2}):(\d{2})$/.exec(hm);
  if (!m) throw new Error(`Bad time: ${hm}`);
  return Number(m[1]) * 60 + Number(m[2]);
}

/** Момент «сегодня в HH:MM» по заводу для дня, содержащего ms. */
export function atLocalTime(ms: number, hm: string, utcOffsetMin: number): number {
  return startOfLocalDay(ms, utcOffsetMin) + parseHm(hm) * MINUTE;
}

/** Округление вниз до начала слота. */
export function floorToSlot(ms: number, slotMinutes: number, utcOffsetMin: number): number {
  const dayStart = startOfLocalDay(ms, utcOffsetMin);
  const step = slotMinutes * MINUTE;
  return dayStart + Math.floor((ms - dayStart) / step) * step;
}

/** «1 ч 11 мин» без локализации единиц — клиент локализует сам; здесь — разбиение. */
export function splitDuration(ms: number): { h: number; m: number } {
  const total = Math.max(0, Math.round(ms / MINUTE));
  return { h: Math.floor(total / 60), m: total % 60 };
}
