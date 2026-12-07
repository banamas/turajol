/** Отдельные взвешивания визита: 1 — первое, 2 — второе, 3+ — контрольные. */
import { asc, eq, max } from 'drizzle-orm';
import { newId } from '../../core/ids';
import type { Db } from '../client';
import { weighings } from '../schema';
import type { NewWeighingRow, WeighingRow, WithOptionalId } from '../types';

export function insert(db: Db, row: WithOptionalId<NewWeighingRow>): WeighingRow {
  return db
    .insert(weighings)
    .values({ ...row, id: row.id ?? newId('wg') })
    .returning()
    .get();
}

export function listByVisit(db: Db, visitId: string): WeighingRow[] {
  return db
    .select()
    .from(weighings)
    .where(eq(weighings.visitId, visitId))
    .orderBy(asc(weighings.seq), asc(weighings.at))
    .all();
}

/** Следующий номер взвешивания визита (1, 2, затем контрольные). */
export function nextSeq(db: Db, visitId: string): number {
  const row = db
    .select({ value: max(weighings.seq) })
    .from(weighings)
    .where(eq(weighings.visitId, visitId))
    .get();
  return (row?.value ?? 0) + 1;
}
