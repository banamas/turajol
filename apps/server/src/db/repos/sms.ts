/** Журнал SMS (исходящие и входящие команды водителей). */
import { and, asc, count, desc, eq, gte, type SQL } from 'drizzle-orm';
import { newId } from '../../core/ids';
import { notFound } from '../../core/errors';
import type { Db } from '../client';
import { sms } from '../schema';
import type { NewSmsRow, SmsRow, WithOptionalId } from '../types';

export type SmsPatch = Partial<Pick<NewSmsRow, 'status' | 'attempts' | 'channel' | 'visitId'>>;
export type SmsStatus = SmsRow['status'];

export interface SmsListOptions {
  phone?: string;
  since?: number;
  limit?: number;
}

export function insert(db: Db, row: WithOptionalId<NewSmsRow>): SmsRow {
  return db
    .insert(sms)
    .values({ ...row, id: row.id ?? newId('sms') })
    .returning()
    .get();
}

export function getById(db: Db, id: string): SmsRow | null {
  return db.select().from(sms).where(eq(sms.id, id)).get() ?? null;
}

/** Новые сверху. */
export function list(db: Db, opts: SmsListOptions = {}): SmsRow[] {
  const conditions: SQL[] = [];
  if (opts.phone !== undefined) conditions.push(eq(sms.phone, opts.phone));
  if (opts.since !== undefined) conditions.push(gte(sms.at, opts.since));
  return db
    .select()
    .from(sms)
    .where(and(...conditions))
    .orderBy(desc(sms.at))
    .limit(opts.limit ?? 200)
    .all();
}

/** Очередь на отправку — старые первыми. */
export function listByStatus(db: Db, status: SmsStatus, limit = 100): SmsRow[] {
  return db.select().from(sms).where(eq(sms.status, status)).orderBy(asc(sms.at)).limit(limit).all();
}

export function countByStatus(db: Db, status: SmsStatus): number {
  return db.select({ value: count() }).from(sms).where(eq(sms.status, status)).get()?.value ?? 0;
}

export function update(db: Db, id: string, patch: SmsPatch): SmsRow {
  const row = db.update(sms).set(patch).where(eq(sms.id, id)).returning().get();
  if (!row) throw notFound('sms', id);
  return row;
}
