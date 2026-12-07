/**
 * Снимок «обучаемых» данных сразу после сида: CUSUM поставщиков, статистика водителей,
 * профили маршрутов. За демо-день они меняются (тревога CUSUM обнуляет S, водители набирают рейсы),
 * а сброс демо возвращает их — чтобы сценарий повторялся один в один.
 */
import { eq } from 'drizzle-orm';
import { z } from 'zod';
import type { Db } from '../client';
import * as kvRepo from '../repos/kv';
import * as routesRepo from '../repos/routes';
import * as supplierStatsRepo from '../repos/supplier-stats';
import { drivers, routes } from '../schema';

const SeedSnapshotSchema = z.object({
  supplierStats: z.array(
    z.object({
      supplierId: z.string(),
      materialId: z.string(),
      cusum: z.number(),
      trips: z.number().int(),
      sumXSinceReset: z.number(),
      nSinceReset: z.number().int(),
      lastAlarmAt: z.number().nullable(),
    }),
  ),
  drivers: z.array(
    z.object({
      id: z.string(),
      rating: z.number(),
      trips: z.number().int(),
      onTimeTrips: z.number().int(),
      streak: z.number().int(),
      noShows30d: z.number().int(),
      etaBias: z.number(),
      etaBiasN: z.number().int(),
    }),
  ),
  routes: z.array(
    z.object({
      id: z.string(),
      speedProfile: z.array(z.number()),
      kappa2: z.number(),
      stopRateMinPerKm: z.number(),
    }),
  ),
});
export type SeedSnapshot = z.infer<typeof SeedSnapshotSchema>;

export function takeSnapshot(db: Db): SeedSnapshot {
  const driverRows = db
    .select({
      id: drivers.id,
      rating: drivers.rating,
      trips: drivers.trips,
      onTimeTrips: drivers.onTimeTrips,
      streak: drivers.streak,
      noShows30d: drivers.noShows30d,
      etaBias: drivers.etaBias,
      etaBiasN: drivers.etaBiasN,
    })
    .from(drivers)
    .all();
  return {
    supplierStats: supplierStatsRepo.list(db),
    drivers: driverRows,
    routes: routesRepo.list(db).map((r) => ({
      id: r.id,
      speedProfile: r.speedProfile,
      kappa2: r.kappa2,
      stopRateMinPerKm: r.stopRateMinPerKm,
    })),
  };
}

export function saveSnapshot(db: Db, snapshot: SeedSnapshot): void {
  kvRepo.set(db, kvRepo.KV_KEYS.seedSnapshot, snapshot);
}

/** null — снимка нет (БД создана не сидом) или он не читается. */
export function loadSnapshot(db: Db): SeedSnapshot | null {
  const parsed = SeedSnapshotSchema.safeParse(kvRepo.get(db, kvRepo.KV_KEYS.seedSnapshot));
  return parsed.success ? parsed.data : null;
}

/** Возвращает данные из снимка. Водителей и маршруты, которых уже нет, пропускает. */
export function restoreSnapshot(db: Db, snapshot: SeedSnapshot): void {
  for (const row of snapshot.supplierStats) supplierStatsRepo.upsert(db, row);
  for (const { id, ...stats } of snapshot.drivers)
    db.update(drivers).set(stats).where(eq(drivers.id, id)).run();
  for (const { id, ...learning } of snapshot.routes)
    db.update(routes).set(learning).where(eq(routes.id, id)).run();
}
