/**
 * Сид демо-мира: справочники ARCHITECTURE §6, парк ~70 водителей и 14 дней истории пилота.
 *
 * Идемпотентен (повторный вызов ничего не делает) и детерминирован (тот же now → те же данные).
 * Сегодняшние записи не создаёт — это делает симулятор через сервисы.
 */
import { z } from 'zod';
import type { Db } from '../client';
import * as kvRepo from '../repos/kv';
import {
  aiDecisions,
  alerts,
  drivers,
  materials,
  plateReads,
  points,
  routes,
  staffUsers,
  stockMovements,
  supplierStats,
  suppliers,
  vehicles,
  visitEvents,
  visits,
  waybills,
  weighings,
} from '../schema';
import { DEFAULT_SETTINGS, DEFAULT_UTC_OFFSET_MIN } from '../settings';
import { buildFleet } from './fleet';
import { generateHistory } from './history';
import { insertChunked } from './insert';
import { fleetRows, materialRows, pointRows, staffRows, supplierRows } from './reference';
import { buildRouteRows } from './routes';
import { DEMO_PLANT_NAME } from './world';
import { saveSnapshot, takeSnapshot } from './snapshot';

/**
 * Меняется при изменении состава демо-мира — по нему видно, каким сидом создана БД.
 * Демо-режим пересоздаёт базу другой версии (см. isSeedStale).
 *   2 — маршруты по настоящим дорогам (OSRM / OpenStreetMap) до ворот площадки у трассы KAZ01.
 *   3 — названия завода и контрагентов без служебной пометки «(демо)» (их видит водитель).
 */
export const SEED_VERSION = 3;

const SeedMetaSchema = z.object({
  version: z.number().int(),
  seededAt: z.number(),
  /** Начало первого дня истории. */
  historyFrom: z.number(),
  /** Начало «сегодня» на момент сида: всё раньше — история, её сброс демо не трогает. */
  historyTo: z.number(),
});
export type SeedMeta = z.infer<typeof SeedMetaSchema>;

export interface SeedOptions {
  now: number;
  utcOffsetMin?: number;
}

export interface SeedResult {
  /** false — БД уже была засеяна, ничего не изменено. */
  seeded: boolean;
  meta: SeedMeta;
}

export function getSeedMeta(db: Db): SeedMeta | null {
  const parsed = SeedMetaSchema.safeParse(kvRepo.get(db, kvRepo.KV_KEYS.seedMeta));
  return parsed.success ? parsed.data : null;
}

export function seedDatabase(
  db: Db,
  { now, utcOffsetMin = DEFAULT_UTC_OFFSET_MIN }: SeedOptions,
): SeedResult {
  const existing = getSeedMeta(db);
  if (existing) return { seeded: false, meta: existing };

  const fleet = buildFleet();
  const history = generateHistory({ now, utcOffsetMin, fleet });
  const people = fleetRows(fleet, history.driverStats, history.from);
  const meta: SeedMeta = {
    version: SEED_VERSION,
    seededAt: now,
    historyFrom: history.from,
    historyTo: history.to,
  };

  db.transaction((tx) => {
    kvRepo.set(tx, kvRepo.KV_KEYS.settings, { ...DEFAULT_SETTINGS, plantName: { ...DEMO_PLANT_NAME }, utcOffsetMin });
    insertChunked(tx, points, pointRows());
    insertChunked(tx, materials, materialRows());
    insertChunked(tx, routes, buildRouteRows());
    insertChunked(tx, suppliers, supplierRows());
    insertChunked(tx, staffUsers, staffRows());
    insertChunked(tx, drivers, people.drivers);
    insertChunked(tx, vehicles, people.vehicles);

    const h = history.rows;
    insertChunked(tx, visits, h.visits);
    insertChunked(tx, visitEvents, h.events);
    insertChunked(tx, weighings, h.weighings);
    insertChunked(tx, plateReads, h.plateReads);
    insertChunked(tx, waybills, h.waybills);
    insertChunked(tx, alerts, h.alerts);
    insertChunked(tx, aiDecisions, h.aiDecisions);
    insertChunked(tx, stockMovements, h.stockMovements);
    insertChunked(tx, supplierStats, history.supplierStats);

    saveSnapshot(tx, takeSnapshot(tx));
    // Метка «засеяно» — последней: если что-то выше упадёт, транзакция откатится целиком.
    kvRepo.set(tx, kvRepo.KV_KEYS.seedMeta, meta);
  });
  return { seeded: true, meta };
}
