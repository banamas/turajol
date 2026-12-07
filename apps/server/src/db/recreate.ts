/**
 * Пересоздание файла БД: удалить (вместе с -wal/-shm), применить миграции, засеять демо-мир.
 * Используется CLI `npm run db:reset` и может вызываться при старте демо, если история устарела.
 */
import { mkdirSync, rmSync } from 'node:fs';
import { dirname } from 'node:path';
import { startOfLocalDay } from '@tz/shared';
import { openMigratedDatabase, type DatabaseHandle, type Db } from './client';
import { getSeedMeta, SEED_VERSION, seedDatabase, type SeedMeta } from './seed';
import { DEFAULT_UTC_OFFSET_MIN } from './settings';

export interface RecreateOptions {
  now: number;
  utcOffsetMin?: number;
}

function removeDatabaseFiles(file: string): void {
  for (const suffix of ['', '-wal', '-shm']) rmSync(`${file}${suffix}`, { force: true });
}

/** Файл не должен быть открыт другим процессом (на Windows удаление открытого файла падает). */
export function recreateDatabase(
  file: string,
  { now, utcOffsetMin = DEFAULT_UTC_OFFSET_MIN }: RecreateOptions,
): { handle: DatabaseHandle; meta: SeedMeta } {
  removeDatabaseFiles(file);
  mkdirSync(dirname(file), { recursive: true });
  const handle = openMigratedDatabase(file);
  try {
    const { meta } = seedDatabase(handle.db, { now, utcOffsetMin });
    return { handle, meta };
  } catch (err) {
    handle.sqlite.close();
    throw err;
  }
}

/**
 * История устарела: БД не засеяна, засеяна в другой день (тогда между историей и «сегодня»
 * дыра, а графики пилота обрываются) или другой версией демо-мира (старые маршруты и справочники).
 * Демо-режиму в этом случае стоит пересоздать БД.
 */
export function isSeedStale(db: Db, now: number, utcOffsetMin: number = DEFAULT_UTC_OFFSET_MIN): boolean {
  const meta = getSeedMeta(db);
  return meta === null || meta.version !== SEED_VERSION || meta.historyTo !== startOfLocalDay(now, utcOffsetMin);
}
