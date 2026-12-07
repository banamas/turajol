/** Распознавания госномеров на КПП (камера, веб-камера, ручной ввод, QR-пропуск). */
import { and, desc, eq, gte, type SQL } from 'drizzle-orm';
import { newId } from '../../core/ids';
import { notFound } from '../../core/errors';
import type { Db } from '../client';
import { plateReads } from '../schema';
import type { NewPlateReadRow, PlateReadRow, WithOptionalId } from '../types';

/** После подтверждения оператором меняется решение и найденный визит. */
export type PlateReadPatch = Partial<
  Pick<NewPlateReadRow, 'decision' | 'reason' | 'matchedVisitId' | 'matchedPlate' | 'distance'>
>;

export interface PlateReadListOptions {
  gateId?: string;
  since?: number;
  limit?: number;
}

export function insert(db: Db, row: WithOptionalId<NewPlateReadRow>): PlateReadRow {
  return db
    .insert(plateReads)
    .values({ ...row, id: row.id ?? newId('pr') })
    .returning()
    .get();
}

export function getById(db: Db, id: string): PlateReadRow | null {
  return db.select().from(plateReads).where(eq(plateReads.id, id)).get() ?? null;
}

/** Новые сверху. */
export function list(db: Db, opts: PlateReadListOptions = {}): PlateReadRow[] {
  const conditions: SQL[] = [];
  if (opts.gateId !== undefined) conditions.push(eq(plateReads.gateId, opts.gateId));
  if (opts.since !== undefined) conditions.push(gte(plateReads.at, opts.since));
  return db
    .select()
    .from(plateReads)
    .where(and(...conditions))
    .orderBy(desc(plateReads.at))
    .limit(opts.limit ?? 100)
    .all();
}

export function latestForGate(db: Db, gateId: string): PlateReadRow | null {
  return (
    db.select().from(plateReads).where(eq(plateReads.gateId, gateId)).orderBy(desc(plateReads.at)).get() ??
    null
  );
}

export function update(db: Db, id: string, patch: PlateReadPatch): PlateReadRow {
  const row = db.update(plateReads).set(patch).where(eq(plateReads.id, id)).returning().get();
  if (!row) throw notFound('plate read', id);
  return row;
}
