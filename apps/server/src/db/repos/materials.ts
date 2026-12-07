/** Материалы и их складской остаток (тонны). */
import { asc, eq, sql } from 'drizzle-orm';
import { notFound } from '../../core/errors';
import type { Db } from '../client';
import { materials } from '../schema';
import type { MaterialRow } from '../types';

export function list(db: Db): MaterialRow[] {
  return db.select().from(materials).orderBy(asc(materials.sort), asc(materials.id)).all();
}

export function getById(db: Db, id: string): MaterialRow | null {
  return db.select().from(materials).where(eq(materials.id, id)).get() ?? null;
}

/**
 * Атомарно меняет остаток на deltaT тонн и возвращает новый остаток.
 * Без ограничения снизу/сверху: «ушли в минус» — это сигнал для тревоги, а не ошибка записи.
 */
export function adjustStock(db: Db, id: string, deltaT: number): number {
  const row = db
    .update(materials)
    .set({ stockT: sql`${materials.stockT} + ${deltaT}` })
    .where(eq(materials.id, id))
    .returning({ stockT: materials.stockT })
    .get();
  if (!row) throw notFound('material', id);
  return row.stockT;
}

export function setStock(db: Db, id: string, stockT: number): void {
  const row = db
    .update(materials)
    .set({ stockT })
    .where(eq(materials.id, id))
    .returning({ id: materials.id })
    .get();
  if (!row) throw notFound('material', id);
}
