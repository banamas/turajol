/** Внедряемый fetch: в тестах подменяется, в проде — встроенный fetch Node 22. */
export type FetchFn = typeof fetch;

/**
 * Прочитать тело ответа как текст. Тело читаем всегда, даже если оно не нужно, —
 * иначе соединение keep-alive не вернётся в пул. Сбой чтения тела после полученного
 * статуса не меняет исход запроса, поэтому даёт пустую строку.
 */
export async function readBodyText(response: Response): Promise<string> {
  try {
    return await response.text();
  } catch {
    return '';
  }
}

/** Пытается разобрать JSON; не-JSON (например, «OK» от простого шлюза) → null. */
export function parseJsonSafely(text: string): unknown {
  if (text.trim() === '') return null;
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return null;
  }
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
