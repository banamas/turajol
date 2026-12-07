/**
 * Визиты (рейсы). Только чтение/запись строк — переходы статусов проверяет домен,
 * журнал и события пишет сервис в той же транзакции.
 */
import { and, asc, desc, eq, gte, inArray, isNotNull, lt, max, notInArray, sql } from 'drizzle-orm';
import { ACTIVE_STATUSES, ON_SITE_STATUSES, type VisitStatus } from '@tz/shared';
import { notFound } from '../../core/errors';
import type { Db } from '../client';
import { visits } from '../schema';
import type { NewVisitRow, VisitRow } from '../types';

/** Изменение визита: updatedAt обязателен — время берётся из clock сервиса, а не из БД. */
export type VisitPatch = Partial<Omit<NewVisitRow, 'id' | 'seq' | 'createdAt'>> & { updatedAt: number };

/**
 * Момент, к которому визит относится по дням: окно записи, а у машин без записи — въезд,
 * у остальных — создание. Используется для выборок «визиты дня/смены».
 */
const visitDayAt = sql<number>`coalesce(${visits.slotStart}, ${visits.gateInAt}, ${visits.createdAt})`;

export function insert(db: Db, row: NewVisitRow): VisitRow {
  return db.insert(visits).values(row).returning().get();
}

export function getById(db: Db, id: string): VisitRow | null {
  return db.select().from(visits).where(eq(visits.id, id)).get() ?? null;
}

export function getByPassCode(db: Db, passCode: string): VisitRow | null {
  return db.select().from(visits).where(eq(visits.passCode, passCode)).get() ?? null;
}

export function listByIds(db: Db, ids: readonly string[]): VisitRow[] {
  if (ids.length === 0) return [];
  return db
    .select()
    .from(visits)
    .where(inArray(visits.id, [...ids]))
    .all();
}

/**
 * Активные визиты машины: сначала те, что уже на территории, затем по времени окна.
 * Обычно один, но водитель может быть записан на сегодня и на завтра.
 */
export function listActiveByPlate(db: Db, plate: string): VisitRow[] {
  const rows = db
    .select()
    .from(visits)
    .where(and(eq(visits.plate, plate), inArray(visits.status, [...ACTIVE_STATUSES])))
    .all();
  const onSiteRank = (v: VisitRow) => (ON_SITE_STATUSES.includes(v.status) ? 0 : 1);
  const timeOf = (v: VisitRow) => v.slotStart ?? v.createdAt;
  return rows.sort((a, b) => onSiteRank(a) - onSiteRank(b) || timeOf(a) - timeOf(b));
}

export function findActiveByPlate(db: Db, plate: string): VisitRow | null {
  return listActiveByPlate(db, plate)[0] ?? null;
}

export function listActive(db: Db): VisitRow[] {
  return db
    .select()
    .from(visits)
    .where(inArray(visits.status, [...ACTIVE_STATUSES]))
    .orderBy(asc(visitDayAt), asc(visits.seq))
    .all();
}

/** Визиты, относящиеся к интервалу [from, to) — см. visitDayAt. */
export function listByRange(db: Db, from: number, to: number): VisitRow[] {
  return db
    .select()
    .from(visits)
    .where(and(gte(visitDayAt, from), lt(visitDayAt, to)))
    .orderBy(asc(visitDayAt), asc(visits.seq))
    .all();
}

/** История водителя — новые сверху. */
export function listByDriver(db: Db, driverId: string, opts: { limit?: number } = {}): VisitRow[] {
  return db
    .select()
    .from(visits)
    .where(eq(visits.driverId, driverId))
    .orderBy(desc(sql`coalesce(${visits.slotStart}, ${visits.createdAt})`))
    .limit(opts.limit ?? 50)
    .all();
}

/** Визиты с окном в [from, to); при заданных статусах — только они. */
export function listForSlotRange(
  db: Db,
  from: number,
  to: number,
  statuses?: readonly VisitStatus[],
): VisitRow[] {
  const inRange = and(gte(visits.slotStart, from), lt(visits.slotStart, to));
  const where = statuses ? and(inRange, inArray(visits.status, [...statuses])) : inRange;
  return db.select().from(visits).where(where).orderBy(asc(visits.slotStart), asc(visits.seq)).all();
}

/**
 * Сколько визитов занимают каждое окно в [from, to), кроме визитов в статусах excluded.
 * Только счётчики, без чтения строк — планировщик спрашивает это каждую минуту.
 */
export function countBySlot(
  db: Db,
  from: number,
  to: number,
  excluded: readonly VisitStatus[],
): Map<number, number> {
  const rows = db
    .select({ slotStart: visits.slotStart, n: sql<number>`count(*)` })
    .from(visits)
    .where(and(gte(visits.slotStart, from), lt(visits.slotStart, to), notInArray(visits.status, [...excluded])))
    .groupBy(visits.slotStart)
    .all();
  return new Map(rows.flatMap((r) => (r.slotStart === null ? [] : [[r.slotStart, Number(r.n)] as const])));
}

export function update(db: Db, id: string, patch: VisitPatch): VisitRow {
  const row = db.update(visits).set(patch).where(eq(visits.id, id)).returning().get();
  if (!row) throw notFound('visit', id);
  return row;
}

/** Следующий порядковый номер (ТЖ-0001…). Вызывать в той же транзакции, что и insert. */
export function nextSeq(db: Db): number {
  const row = db
    .select({ value: max(visits.seq) })
    .from(visits)
    .get();
  return (row?.value ?? 0) + 1;
}

/**
 * Тары машины по завершённым рейсам, новые первыми (для детектора аномалии тары).
 * Привоз: тара — второе взвешивание (после разгрузки); вывоз — первое (до погрузки).
 */
export function listRecentTares(db: Db, plate: string, limit = 10): number[] {
  const rows = db
    .select({ direction: visits.direction, first: visits.weigh1Kg, second: visits.weigh2Kg })
    .from(visits)
    .where(and(eq(visits.plate, plate), eq(visits.status, 'completed'), isNotNull(visits.gateOutAt)))
    .orderBy(desc(visits.gateOutAt))
    .limit(limit)
    .all();
  const tares: number[] = [];
  for (const r of rows) {
    const tare = r.direction === 'inbound' ? r.second : r.first;
    if (tare !== null) tares.push(tare);
  }
  return tares;
}
