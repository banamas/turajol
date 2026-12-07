/** Маршруты до ворот завода: полилиния и обучаемые параметры ETA. */
import { asc, eq } from 'drizzle-orm';
import { notFound } from '../../core/errors';
import type { Db } from '../client';
import { routes } from '../schema';
import type { NewRouteRow, RouteRow } from '../types';

/** Что обучается после рейсов: профиль скорости по часам, разброс ошибки, частота остановок. */
export type RouteLearningPatch = Partial<Pick<NewRouteRow, 'speedProfile' | 'kappa2' | 'stopRateMinPerKm'>>;

export function list(db: Db): RouteRow[] {
  return db.select().from(routes).orderBy(asc(routes.id)).all();
}

export function getById(db: Db, id: string): RouteRow | null {
  return db.select().from(routes).where(eq(routes.id, id)).get() ?? null;
}

export function updateLearning(db: Db, id: string, patch: RouteLearningPatch): RouteRow {
  const row = db.update(routes).set(patch).where(eq(routes.id, id)).returning().get();
  if (!row) throw notFound('route', id);
  return row;
}
