/**
 * Выборки, которые нужны только сервисам и которых нет в репозиториях слоя db.
 * Только чтение; запись идёт через репозитории.
 */
import { and, desc, eq, inArray, max } from 'drizzle-orm';
import type { Db } from '../db/client';
import { plateReads, visitEvents, weighings } from '../db/schema';
import type { PlateReadRow } from '../db/types';

/** Кем записаны действия водителя в журнале: сам водитель или симулятор демо. */
const DRIVER_ACTORS = ['driver', 'sim'];

/** Последнее действие водителя (кнопка, SMS, запись) по каждому визиту — «признак жизни». */
export function lastDriverActions(db: Db, visitIds: readonly string[]): Map<string, number> {
  if (visitIds.length === 0) return new Map();
  const rows = db
    .select({ visitId: visitEvents.visitId, at: max(visitEvents.at) })
    .from(visitEvents)
    .where(and(inArray(visitEvents.visitId, [...visitIds]), inArray(visitEvents.actor, DRIVER_ACTORS)))
    .groupBy(visitEvents.visitId)
    .all();
  const result = new Map<string, number>();
  for (const r of rows) if (r.at !== null) result.set(r.visitId, r.at);
  return result;
}

/** Распознавания номеров, сопоставленные с визитом (новые сверху). */
export function plateReadsForVisit(db: Db, visitId: string): PlateReadRow[] {
  return db
    .select()
    .from(plateReads)
    .where(eq(plateReads.matchedVisitId, visitId))
    .orderBy(desc(plateReads.at))
    .limit(20)
    .all();
}

/** Визиты, взвешенные на весовой последними (новые первыми, без повторов). */
export function lastWeighedOnScale(db: Db, scaleId: string, limit: number): string[] {
  const rows = db
    .select({ visitId: weighings.visitId })
    .from(weighings)
    .where(eq(weighings.scaleId, scaleId))
    .orderBy(desc(weighings.at))
    .limit(limit * 3)
    .all();
  return [...new Set(rows.map((r) => r.visitId))].slice(0, limit);
}
