/** Состояние CUSUM по паре (поставщик, материал). Пересчитывает домен, здесь — только хранение. */
import { and, asc, eq } from 'drizzle-orm';
import type { Db } from '../client';
import { supplierStats } from '../schema';
import type { SupplierStatsRow } from '../types';

export function get(db: Db, supplierId: string, materialId: string): SupplierStatsRow | null {
  return (
    db
      .select()
      .from(supplierStats)
      .where(and(eq(supplierStats.supplierId, supplierId), eq(supplierStats.materialId, materialId)))
      .get() ?? null
  );
}

export function list(db: Db): SupplierStatsRow[] {
  return db
    .select()
    .from(supplierStats)
    .orderBy(asc(supplierStats.supplierId), asc(supplierStats.materialId))
    .all();
}

/** Записывает состояние целиком (вставка или замена по паре поставщик+материал). */
export function upsert(db: Db, row: SupplierStatsRow): SupplierStatsRow {
  const state = {
    cusum: row.cusum,
    trips: row.trips,
    sumXSinceReset: row.sumXSinceReset,
    nSinceReset: row.nSinceReset,
    lastAlarmAt: row.lastAlarmAt,
  };
  return db
    .insert(supplierStats)
    .values(row)
    .onConflictDoUpdate({ target: [supplierStats.supplierId, supplierStats.materialId], set: state })
    .returning()
    .get();
}
