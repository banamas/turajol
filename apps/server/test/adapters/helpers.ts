import type { AdapterLogger } from '../../src/adapters/types';

export interface LogEntry {
  level: 'info' | 'warn' | 'error';
  obj: unknown;
  msg: string | undefined;
}

export type TestLogger = AdapterLogger & { entries: LogEntry[] };

/** Логгер, который копит записи — тесты проверяют, что адаптер сообщил о сбое. */
export function createTestLogger(): TestLogger {
  const entries: LogEntry[] = [];
  const at =
    (level: LogEntry['level']) =>
    (obj: unknown, msg?: string): void => {
      entries.push({ level, obj, msg });
    };
  return { entries, info: at('info'), warn: at('warn'), error: at('error') };
}

/** UCS-2 hex → строка (обратная операция к encodeUcs2Hex, независимая реализация). */
export function decodeUcs2Hex(hex: string): string {
  const units: number[] = [];
  for (let i = 0; i < hex.length; i += 4) units.push(parseInt(hex.slice(i, i + 4), 16));
  return String.fromCharCode(...units);
}

/** Ждать условия в реальном времени (для тестов с настоящими сокетами). */
export async function waitFor(predicate: () => boolean, timeoutMs = 3_000, stepMs = 10): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (!predicate()) {
    if (Date.now() > deadline) throw new Error('waitFor: condition not met in time');
    await new Promise((resolve) => setTimeout(resolve, stepMs));
  }
}

/** Ответ fetch для подмены сети. */
export function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
}
