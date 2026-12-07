/**
 * Безопасное чтение параметров из Params сервера (значения — примитивы или null).
 * Сервер пишется параллельно: любой параметр может отсутствовать — тогда текст берёт вариант попроще.
 */
import type { Params } from '@tz/shared';

export function numParam(params: Params, key: string): number | null {
  const value = params[key];
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

export function strParam(params: Params, key: string): string | null {
  const value = params[key];
  return typeof value === 'string' && value.length > 0 ? value : null;
}

/** Первое не-null значение — параметр сервера, затем запасной источник (визит, прогноз склада). */
export function firstKnown<T>(...values: ReadonlyArray<T | null | undefined>): T | null {
  for (const value of values) if (value !== null && value !== undefined) return value;
  return null;
}

/** Есть ли все значения — тогда можно брать подробный вариант текста. */
export function allKnown<K extends string>(values: Record<K, string | null>): values is Record<K, string> {
  return Object.values(values).every((value) => value !== null);
}
