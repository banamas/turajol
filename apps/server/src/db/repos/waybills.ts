/** Накладные: бумажная ТТН, э-ТТН (ЕСУТД), СНТ (ИС ЭСФ). */
import { and, desc, eq, inArray } from 'drizzle-orm';
import { newId } from '../../core/ids';
import { notFound } from '../../core/errors';
import type { Db } from '../client';
import { waybills } from '../schema';
import type { NewWaybillRow, WaybillRow, WithOptionalId } from '../types';

export type WaybillPatch = Partial<Omit<NewWaybillRow, 'id'>>;

/** Накладные, по которым груз ещё не принят: выдана или в пути. */
const OPEN_STATUSES: readonly WaybillRow['status'][] = ['issued', 'in_transit'];

export function create(db: Db, row: WithOptionalId<NewWaybillRow>): WaybillRow {
  return db
    .insert(waybills)
    .values({ ...row, id: row.id ?? newId('wb') })
    .returning()
    .get();
}

export function getById(db: Db, id: string): WaybillRow | null {
  return db.select().from(waybills).where(eq(waybills.id, id)).get() ?? null;
}

export function listByIds(db: Db, ids: readonly string[]): WaybillRow[] {
  if (ids.length === 0) return [];
  return db
    .select()
    .from(waybills)
    .where(inArray(waybills.id, [...ids]))
    .all();
}

/** Самая свежая незакрытая накладная на машину — её подтягивает КПП по прочитанному номеру. */
export function findOpenByPlate(db: Db, plate: string): WaybillRow | null {
  return (
    db
      .select()
      .from(waybills)
      .where(and(eq(waybills.plate, plate), inArray(waybills.status, [...OPEN_STATUSES])))
      .orderBy(desc(waybills.issuedAt))
      .get() ?? null
  );
}

export function update(db: Db, id: string, patch: WaybillPatch): WaybillRow {
  const row = db.update(waybills).set(patch).where(eq(waybills.id, id)).returning().get();
  if (!row) throw notFound('waybill', id);
  return row;
}
