/** Водители: учётная запись по телефону и накопленная статистика пунктуальности. */
import { asc, eq, inArray } from 'drizzle-orm';
import { notFound } from '../../core/errors';
import type { Db } from '../client';
import { drivers } from '../schema';
import type { DriverRow, NewDriverRow } from '../types';

export type DriverPatch = Partial<Omit<NewDriverRow, 'id' | 'createdAt'>>;

export function insert(db: Db, row: NewDriverRow): DriverRow {
  return db.insert(drivers).values(row).returning().get();
}

export function getById(db: Db, id: string): DriverRow | null {
  return db.select().from(drivers).where(eq(drivers.id, id)).get() ?? null;
}

/** Телефон — в нормализованном виде (normalizePhone из @tz/shared). */
export function getByPhone(db: Db, phone: string): DriverRow | null {
  return db.select().from(drivers).where(eq(drivers.phone, phone)).get() ?? null;
}

export function listByIds(db: Db, ids: readonly string[]): DriverRow[] {
  if (ids.length === 0) return [];
  return db
    .select()
    .from(drivers)
    .where(inArray(drivers.id, [...ids]))
    .all();
}

/** Все водители; simulated — только созданные сидом/симулятором (или только живые). */
export function list(db: Db, opts: { simulated?: boolean } = {}): DriverRow[] {
  const query = db.select().from(drivers);
  const filtered = opts.simulated === undefined ? query : query.where(eq(drivers.simulated, opts.simulated));
  return filtered.orderBy(asc(drivers.name)).all();
}

export function update(db: Db, id: string, patch: DriverPatch): DriverRow {
  const row = db.update(drivers).set(patch).where(eq(drivers.id, id)).returning().get();
  if (!row) throw notFound('driver', id);
  return row;
}
