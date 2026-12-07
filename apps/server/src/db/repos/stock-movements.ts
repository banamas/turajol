/** Движения склада: приход, отгрузка, расход на производство, выпуск, корректировка. */
import { and, asc, eq, gte, lt, sum, type SQL } from 'drizzle-orm';
import { newId } from '../../core/ids';
import type { Db } from '../client';
import { stockMovements } from '../schema';
import type { NewStockMovementRow, StockMovementRow, WithOptionalId } from '../types';

export type StockMovementReason = StockMovementRow['reason'];

export interface StockMovementQuery {
  materialId?: string;
  reason?: StockMovementReason;
  from: number;
  to: number;
}

function rangeConditions(q: StockMovementQuery): SQL[] {
  const conditions: SQL[] = [gte(stockMovements.at, q.from), lt(stockMovements.at, q.to)];
  if (q.materialId !== undefined) conditions.push(eq(stockMovements.materialId, q.materialId));
  if (q.reason !== undefined) conditions.push(eq(stockMovements.reason, q.reason));
  return conditions;
}

export function insert(db: Db, row: WithOptionalId<NewStockMovementRow>): StockMovementRow {
  return db
    .insert(stockMovements)
    .values({ ...row, id: row.id ?? newId('sm') })
    .returning()
    .get();
}

/** Движения за [from, to) — старые первыми. */
export function list(db: Db, q: StockMovementQuery): StockMovementRow[] {
  return db
    .select()
    .from(stockMovements)
    .where(and(...rangeConditions(q)))
    .orderBy(asc(stockMovements.at))
    .all();
}

/** Сумма изменений (тонн) по материалам за [from, to). */
export function sumByMaterial(db: Db, q: StockMovementQuery): Map<string, number> {
  const rows = db
    .select({ materialId: stockMovements.materialId, total: sum(stockMovements.deltaT).mapWith(Number) })
    .from(stockMovements)
    .where(and(...rangeConditions(q)))
    .groupBy(stockMovements.materialId)
    .all();
  return new Map(rows.map((r) => [r.materialId, r.total]));
}
