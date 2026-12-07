/** Точки на схеме завода: стоянка, КПП, весовые, места разгрузки/погрузки, выезд. */
import { asc, eq } from 'drizzle-orm';
import type { PointKind } from '@tz/shared';
import type { Db } from '../client';
import { points } from '../schema';
import type { PointRow } from '../types';

export function list(db: Db): PointRow[] {
  return db.select().from(points).orderBy(asc(points.sort), asc(points.id)).all();
}

export function listByKind(db: Db, kind: PointKind): PointRow[] {
  return db.select().from(points).where(eq(points.kind, kind)).orderBy(asc(points.sort)).all();
}

export function getById(db: Db, id: string): PointRow | null {
  return db.select().from(points).where(eq(points.id, id)).get() ?? null;
}
