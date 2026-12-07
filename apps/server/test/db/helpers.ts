import { openMigratedDatabase, type DatabaseHandle } from '../../src/db/client';
import { seedDatabase, type SeedResult } from '../../src/db/seed';

/** День конкурса, 07:40 по заводу (UTC+5) — как старт демо. */
export const NOW = Date.UTC(2026, 10, 29, 2, 40);
export const UTC_OFFSET_MIN = 300;

export interface SeededDb extends DatabaseHandle {
  seed: SeedResult;
  seedMs: number;
}

export function seededDb(now: number = NOW): SeededDb {
  const handle = openMigratedDatabase();
  const startedAt = performance.now();
  const seed = seedDatabase(handle.db, { now, utcOffsetMin: UTC_OFFSET_MIN });
  return { ...handle, seed, seedMs: performance.now() - startedAt };
}

export function countRows(handle: DatabaseHandle, table: string): number {
  const row = handle.sqlite.prepare(`SELECT count(*) AS n FROM "${table}"`).get() as { n: number };
  return row.n;
}
