/** Журнал решений ИИ-планировщика: что предложено/применено, почему и кем. */
import { and, desc, eq, gte, inArray, isNotNull, lte, type SQL } from 'drizzle-orm';
import type { AiDecisionKind, AiDecisionStatus } from '@tz/shared';
import { newId } from '../../core/ids';
import { notFound } from '../../core/errors';
import type { Db } from '../client';
import { aiDecisions } from '../schema';
import type { AiDecisionRow, NewAiDecisionRow, WithOptionalId } from '../types';

export type AiDecisionPatch = Partial<Omit<NewAiDecisionRow, 'id' | 'visitId' | 'kind'>>;

export interface AiDecisionListOptions {
  since?: number;
  statuses?: readonly AiDecisionStatus[];
  kinds?: readonly AiDecisionKind[];
  visitId?: string;
  limit?: number;
}

export function insert(db: Db, row: WithOptionalId<NewAiDecisionRow>): AiDecisionRow {
  return db
    .insert(aiDecisions)
    .values({ ...row, id: row.id ?? newId('aid') })
    .returning()
    .get();
}

export function getById(db: Db, id: string): AiDecisionRow | null {
  return db.select().from(aiDecisions).where(eq(aiDecisions.id, id)).get() ?? null;
}

/** Новые сверху. */
export function list(db: Db, opts: AiDecisionListOptions = {}): AiDecisionRow[] {
  const conditions: SQL[] = [];
  if (opts.since !== undefined) conditions.push(gte(aiDecisions.at, opts.since));
  if (opts.statuses) conditions.push(inArray(aiDecisions.status, [...opts.statuses]));
  if (opts.kinds) conditions.push(inArray(aiDecisions.kind, [...opts.kinds]));
  if (opts.visitId !== undefined) conditions.push(eq(aiDecisions.visitId, opts.visitId));
  return db
    .select()
    .from(aiDecisions)
    .where(and(...conditions))
    .orderBy(desc(aiDecisions.at))
    .limit(opts.limit ?? 200)
    .all();
}

/** Предложения водителям (offered), срок ответа на которые истёк к моменту now. */
export function listExpiredOffers(db: Db, now: number): AiDecisionRow[] {
  return db
    .select()
    .from(aiDecisions)
    .where(
      and(
        eq(aiDecisions.status, 'offered'),
        isNotNull(aiDecisions.expiresAt),
        lte(aiDecisions.expiresAt, now),
      ),
    )
    .all();
}

export function update(db: Db, id: string, patch: AiDecisionPatch): AiDecisionRow {
  const row = db.update(aiDecisions).set(patch).where(eq(aiDecisions.id, id)).returning().get();
  if (!row) throw notFound('ai decision', id);
  return row;
}
