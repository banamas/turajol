/** Тревоги диспетчеру. Дедупликация по ключу «тип + объект» — решает сервис тревог. */
import { and, desc, eq, gte, inArray, like, ne, type SQL } from 'drizzle-orm';
import type { AlertStatus } from '@tz/shared';
import { newId } from '../../core/ids';
import { notFound } from '../../core/errors';
import type { Db } from '../client';
import { alerts } from '../schema';
import type { AlertRow, NewAlertRow, WithOptionalId } from '../types';

export type AlertPatch = Partial<Omit<NewAlertRow, 'id' | 'dedupeKey'>>;

export interface AlertListOptions {
  statuses?: readonly AlertStatus[];
  /** Только созданные не раньше этого момента. */
  since?: number;
  visitId?: string;
  limit?: number;
}

export function insert(db: Db, row: WithOptionalId<NewAlertRow>): AlertRow {
  return db
    .insert(alerts)
    .values({ ...row, id: row.id ?? newId('al') })
    .returning()
    .get();
}

export function getById(db: Db, id: string): AlertRow | null {
  return db.select().from(alerts).where(eq(alerts.id, id)).get() ?? null;
}

/** Нерешённая (open или ack) тревога с тем же ключом — чтобы не дублировать. */
export function findOpenByDedupeKey(db: Db, dedupeKey: string): AlertRow | null {
  return (
    db
      .select()
      .from(alerts)
      .where(and(eq(alerts.dedupeKey, dedupeKey), ne(alerts.status, 'resolved')))
      .orderBy(desc(alerts.at))
      .get() ?? null
  );
}

/**
 * Нерешённые тревоги, ключ которых начинается с prefix (все случаи одного объекта: «колесо на краю»
 * весовой №1 по любым машинам). LIKE сужает выборку по индексу, startsWith — точное сравнение
 * (в LIKE «_» из типа тревоги — любой символ).
 */
export function listOpenByDedupePrefix(db: Db, prefix: string): AlertRow[] {
  return db
    .select()
    .from(alerts)
    .where(and(like(alerts.dedupeKey, `${prefix}%`), ne(alerts.status, 'resolved')))
    .all()
    .filter((row) => row.dedupeKey.startsWith(prefix));
}

/** Новые сверху. */
export function list(db: Db, opts: AlertListOptions = {}): AlertRow[] {
  const conditions: SQL[] = [];
  if (opts.statuses) conditions.push(inArray(alerts.status, [...opts.statuses]));
  if (opts.since !== undefined) conditions.push(gte(alerts.at, opts.since));
  if (opts.visitId !== undefined) conditions.push(eq(alerts.visitId, opts.visitId));
  return db
    .select()
    .from(alerts)
    .where(and(...conditions))
    .orderBy(desc(alerts.at))
    .limit(opts.limit ?? 200)
    .all();
}

export function update(db: Db, id: string, patch: AlertPatch): AlertRow {
  const row = db.update(alerts).set(patch).where(eq(alerts.id, id)).returning().get();
  if (!row) throw notFound('alert', id);
  return row;
}
