/** Уведомления водителю в приложении (параллельно уходят SMS). */
import { and, count, desc, eq, inArray } from 'drizzle-orm';
import { newId } from '../../core/ids';
import type { Db } from '../client';
import { notifications } from '../schema';
import type { NewNotificationRow, NotificationRow, WithOptionalId } from '../types';

export function insert(db: Db, row: WithOptionalId<NewNotificationRow>): NotificationRow {
  return db
    .insert(notifications)
    .values({ ...row, id: row.id ?? newId('ntf') })
    .returning()
    .get();
}

/** Новые сверху. */
export function listByDriver(db: Db, driverId: string, opts: { limit?: number } = {}): NotificationRow[] {
  return db
    .select()
    .from(notifications)
    .where(eq(notifications.driverId, driverId))
    .orderBy(desc(notifications.at))
    .limit(opts.limit ?? 50)
    .all();
}

export function countUnread(db: Db, driverId: string): number {
  const row = db
    .select({ value: count() })
    .from(notifications)
    .where(and(eq(notifications.driverId, driverId), eq(notifications.read, false)))
    .get();
  return row?.value ?? 0;
}

/** Отмечает прочитанными все (или перечисленные) уведомления водителя. Чужие id игнорируются. */
export function markRead(db: Db, driverId: string, ids?: readonly string[]): void {
  const own = eq(notifications.driverId, driverId);
  const where = ids ? and(own, inArray(notifications.id, [...ids])) : own;
  db.update(notifications).set({ read: true }).where(where).run();
}
