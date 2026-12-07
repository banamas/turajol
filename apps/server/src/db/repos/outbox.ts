/** Исходящая очередь в 1С: гарантированная доставка с повторами. */
import { asc, count, eq, max } from 'drizzle-orm';
import { newId } from '../../core/ids';
import { notFound } from '../../core/errors';
import type { Db } from '../client';
import { integrationOutbox } from '../schema';
import type { NewOutboxRow, OutboxRow, WithOptionalId } from '../types';

export type OutboxStatus = OutboxRow['status'];
export type OutboxPatch = Partial<Pick<NewOutboxRow, 'status' | 'attempts' | 'lastError' | 'sentAt'>>;

export function enqueue(db: Db, row: WithOptionalId<NewOutboxRow>): OutboxRow {
  return db
    .insert(integrationOutbox)
    .values({ ...row, id: row.id ?? newId('ob') })
    .returning()
    .get();
}

/** Старые первыми — порядок доставки. */
export function listByStatus(db: Db, status: OutboxStatus, limit = 50): OutboxRow[] {
  return db
    .select()
    .from(integrationOutbox)
    .where(eq(integrationOutbox.status, status))
    .orderBy(asc(integrationOutbox.at))
    .limit(limit)
    .all();
}

export function countByStatus(db: Db, status: OutboxStatus): number {
  return (
    db.select({ value: count() }).from(integrationOutbox).where(eq(integrationOutbox.status, status)).get()
      ?.value ?? 0
  );
}

/** Момент последней успешной отправки (null — ещё не было). */
export function lastSentAt(db: Db): number | null {
  const row = db
    .select({ value: max(integrationOutbox.sentAt) })
    .from(integrationOutbox)
    .where(eq(integrationOutbox.status, 'sent'))
    .get();
  return row?.value ?? null;
}

export function update(db: Db, id: string, patch: OutboxPatch): OutboxRow {
  const row = db.update(integrationOutbox).set(patch).where(eq(integrationOutbox.id, id)).returning().get();
  if (!row) throw notFound('outbox item', id);
  return row;
}
