/** GPS-пинги водителя по визиту (собираются только в пути — см. принцип «ограниченного GPS»). */
import { and, asc, desc, eq, gte, type SQL } from 'drizzle-orm';
import type { Db } from '../client';
import { locationPings } from '../schema';
import type { NewPingRow, PingRow } from '../types';

export function insert(db: Db, row: NewPingRow): PingRow {
  return db.insert(locationPings).values(row).returning().get();
}

/** Пинги визита по времени (старые первыми); since — только начиная с момента. */
export function listByVisit(
  db: Db,
  visitId: string,
  opts: { since?: number; limit?: number } = {},
): PingRow[] {
  const conditions: SQL[] = [eq(locationPings.visitId, visitId)];
  if (opts.since !== undefined) conditions.push(gte(locationPings.at, opts.since));
  return db
    .select()
    .from(locationPings)
    .where(and(...conditions))
    .orderBy(asc(locationPings.at))
    .limit(opts.limit ?? 1000)
    .all();
}

export function latest(db: Db, visitId: string): PingRow | null {
  return (
    db
      .select()
      .from(locationPings)
      .where(eq(locationPings.visitId, visitId))
      .orderBy(desc(locationPings.at))
      .get() ?? null
  );
}
