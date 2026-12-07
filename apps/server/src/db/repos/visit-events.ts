/** Неизменяемый журнал аудита по визиту: кто, что и когда сделал. */
import { asc, eq } from 'drizzle-orm';
import { newId } from '../../core/ids';
import type { Db } from '../client';
import { visitEvents } from '../schema';
import type { NewVisitEventRow, VisitEventRow, WithOptionalId } from '../types';

export function append(db: Db, event: WithOptionalId<NewVisitEventRow>): VisitEventRow {
  return db
    .insert(visitEvents)
    .values({ ...event, id: event.id ?? newId('vev') })
    .returning()
    .get();
}

export function listByVisit(db: Db, visitId: string): VisitEventRow[] {
  return db
    .select()
    .from(visitEvents)
    .where(eq(visitEvents.visitId, visitId))
    .orderBy(asc(visitEvents.at))
    .all();
}
