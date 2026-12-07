/**
 * Репозитории — по одному модулю на агрегат. Импортируются пространствами имён:
 *   import { visitsRepo } from '../db/repos';
 *   visitsRepo.getById(db, id);
 * Все функции синхронные и принимают как подключение, так и транзакцию (тип Db).
 */
export * as aiDecisionsRepo from './ai-decisions';
export * as alertsRepo from './alerts';
export * as driversRepo from './drivers';
export * as kvRepo from './kv';
export * as materialsRepo from './materials';
export * as notificationsRepo from './notifications';
export * as otpRepo from './otp';
export * as outboxRepo from './outbox';
export * as pingsRepo from './pings';
export * as plateReadsRepo from './plate-reads';
export * as pointsRepo from './points';
export * as routesRepo from './routes';
export * as smsRepo from './sms';
export * as staffUsersRepo from './staff-users';
export * as stockMovementsRepo from './stock-movements';
export * as supplierStatsRepo from './supplier-stats';
export * as suppliersRepo from './suppliers';
export * as vehiclesRepo from './vehicles';
export * as visitEventsRepo from './visit-events';
export * as visitsRepo from './visits';
export * as waybillsRepo from './waybills';
export * as weighingsRepo from './weighings';
export { clearOperationalData } from '../operational';
export type { ClearOperationalOptions, ClearOperationalResult } from '../operational';
