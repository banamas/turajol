/** Персонал завода: диспетчер, КПП, весовщик, руководитель, админ. */
import { asc, eq } from 'drizzle-orm';
import type { StaffRole } from '@tz/shared';
import type { Db } from '../client';
import { staffUsers } from '../schema';
import type { StaffUserRow } from '../types';

export function list(db: Db): StaffUserRow[] {
  return db.select().from(staffUsers).orderBy(asc(staffUsers.id)).all();
}

export function getById(db: Db, id: string): StaffUserRow | null {
  return db.select().from(staffUsers).where(eq(staffUsers.id, id)).get() ?? null;
}

/** Первый сотрудник с ролью — для демо-входа «по роли без PIN». */
export function findByRole(db: Db, role: StaffRole): StaffUserRow | null {
  return (
    db.select().from(staffUsers).where(eq(staffUsers.role, role)).orderBy(asc(staffUsers.id)).get() ?? null
  );
}
