/**
 * Сброс демо-дня: удаляет оперативные данные «сегодня» (визиты и всё, что к ним относится),
 * но сохраняет справочники и 14 дней истории. Остатки склада и обучаемые параметры
 * возвращаются к состоянию сразу после сида — сценарий можно показать заново.
 */
import { and, eq, gte, inArray, or, sql } from 'drizzle-orm';
import type { SQLiteColumn, SQLiteTable } from 'drizzle-orm/sqlite-core';
import type { Db } from './client';
import * as materialsRepo from './repos/materials';
import {
  aiDecisions,
  alerts,
  drivers,
  integrationOutbox,
  locationPings,
  notifications,
  otpCodes,
  plateReads,
  sms,
  stockMovements,
  visitEvents,
  vehicles,
  visits,
  waybills,
  weighings,
} from './schema';
import { loadSnapshot, restoreSnapshot } from './seed/snapshot';
import { MATERIALS } from './seed/world';

export interface ClearOperationalOptions {
  /** Всё, что начинается с этого момента (обычно начало сегодняшних суток), — оперативное. */
  keepHistoryBefore: number;
}

export interface ClearOperationalResult {
  deletedVisits: number;
  /** Удалено живых аккаунтов водителей (телефоны жюри и гостей стенда). */
  deletedLiveDrivers: number;
  /** Удалось ли вернуть CUSUM, статистику водителей и профили маршрутов из снимка сида. */
  restoredSnapshot: boolean;
}

/**
 * Визит оперативный, если создан с отсечки или относится к дню после неё
 * (окно, а у машин без записи — въезд). Запись на завтра, сделанная вчера, тоже удаляется.
 */
function operationalVisitIds(db: Db, cutoff: number) {
  return db
    .select({ id: visits.id })
    .from(visits)
    .where(
      or(
        gte(visits.createdAt, cutoff),
        gte(sql`coalesce(${visits.slotStart}, ${visits.gateInAt}, ${visits.createdAt})`, cutoff),
      ),
    );
}

/**
 * Таблицы, связанные с визитом: [таблица, ссылка на визит, момент записи].
 * Строка удаляется, если относится к оперативному визиту или сама записана после отсечки.
 */
const VISIT_LINKED: readonly (readonly [SQLiteTable, SQLiteColumn, SQLiteColumn])[] = [
  [visitEvents, visitEvents.visitId, visitEvents.at],
  [locationPings, locationPings.visitId, locationPings.at],
  [weighings, weighings.visitId, weighings.at],
  [plateReads, plateReads.matchedVisitId, plateReads.at],
  [aiDecisions, aiDecisions.visitId, aiDecisions.at],
  [alerts, alerts.visitId, alerts.at],
  [notifications, notifications.visitId, notifications.at],
  [sms, sms.visitId, sms.at],
  [stockMovements, stockMovements.visitId, stockMovements.at],
  [waybills, waybills.visitId, waybills.issuedAt],
];

export function clearOperationalData(
  db: Db,
  { keepHistoryBefore: cutoff }: ClearOperationalOptions,
): ClearOperationalResult {
  return db.transaction((tx) => {
    const ids = operationalVisitIds(tx, cutoff);
    // Сначала зависимые строки: подзапрос по визитам должен видеть их до удаления.
    for (const [table, visitId, at] of VISIT_LINKED) {
      tx.delete(table)
        .where(or(inArray(visitId, ids), gte(at, cutoff)))
        .run();
    }
    tx.delete(integrationOutbox).where(gte(integrationOutbox.at, cutoff)).run();
    const deletedVisits = tx.delete(visits).where(inArray(visits.id, ids)).run().changes;
    // Коды входа живут минуты — после сброса им незачем оставаться.
    tx.delete(otpCodes).run();
    const deletedLiveDrivers = deleteLiveDrivers(tx, cutoff);

    for (const m of MATERIALS) materialsRepo.setStock(tx, m.id, m.stockT);
    const snapshot = loadSnapshot(tx);
    if (snapshot) restoreSnapshot(tx, snapshot);
    return { deletedVisits, deletedLiveDrivers, restoredSnapshot: snapshot !== null };
  });
}

/**
 * Персональные данные живых людей (жюри, гости стенда) не переживают сброс демо:
 * удаляем аккаунты, созданные с отсечки, их машины, уведомления и SMS. Водители из сида
 * (симулированные и демо-водитель drv_demo для запасного телефона и SMS-эмулятора) остаются.
 * Машину из сида, которую живой водитель закрепил за собой, не удаляем — только открепляем.
 */
function deleteLiveDrivers(db: Db, cutoff: number): number {
  const live = db
    .select({ id: drivers.id, phone: drivers.phone })
    .from(drivers)
    .where(and(eq(drivers.simulated, false), gte(drivers.createdAt, cutoff)))
    .all();
  if (live.length === 0) return 0;
  const ids = live.map((d) => d.id);
  db.delete(notifications).where(inArray(notifications.driverId, ids)).run();
  db.delete(sms).where(inArray(sms.phone, live.map((d) => d.phone))).run();
  db.delete(vehicles).where(and(inArray(vehicles.driverId, ids), gte(vehicles.createdAt, cutoff))).run();
  db.update(vehicles).set({ driverId: null }).where(inArray(vehicles.driverId, ids)).run();
  return db.delete(drivers).where(inArray(drivers.id, ids)).run().changes;
}
