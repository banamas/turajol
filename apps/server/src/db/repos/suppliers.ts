/** Поставщики сырья и клиенты (покупатели цемента) — справочник. */
import { asc, eq } from 'drizzle-orm';
import type { Db } from '../client';
import { suppliers } from '../schema';
import type { SupplierRow } from '../types';

export function list(db: Db): SupplierRow[] {
  return db.select().from(suppliers).orderBy(asc(suppliers.kind), asc(suppliers.id)).all();
}

export function getById(db: Db, id: string): SupplierRow | null {
  return db.select().from(suppliers).where(eq(suppliers.id, id)).get() ?? null;
}
