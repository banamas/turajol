/**
 * Ключ-значение: настройки завода, метаданные сида, состояние демо, секрет токенов.
 * Значение — произвольный JSON; форму проверяет вызывающий (обычно zod-схемой).
 */
import { eq } from 'drizzle-orm';
import type { Db } from '../client';
import { kv } from '../schema';

/** Известные ключи — чтобы не плодить «магические строки» по коду. */
export const KV_KEYS = {
  settings: 'settings',
  /** Метаданные сида: версия, момент, граница истории. */
  seedMeta: 'seed.meta',
  /** Снимок «обучаемых» данных после сида — восстанавливается при сбросе демо. */
  seedSnapshot: 'seed.snapshot',
  /** Ручной порядок очереди на въезд, который задал диспетчер: id визитов сверху вниз. */
  queueManual: 'queue.manual',
} as const;

export function get(db: Db, key: string): unknown {
  const row = db.select({ value: kv.value }).from(kv).where(eq(kv.key, key)).get();
  return row === undefined ? null : row.value;
}

export function set(db: Db, key: string, value: unknown): void {
  db.insert(kv).values({ key, value }).onConflictDoUpdate({ target: kv.key, set: { value } }).run();
}

export function remove(db: Db, key: string): void {
  db.delete(kv).where(eq(kv.key, key)).run();
}
