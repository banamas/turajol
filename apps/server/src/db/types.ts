/**
 * Типы строк таблиц (select) и вставок (insert). Единое место, чтобы сервисы
 * не выводили их из схемы каждый раз заново.
 */
import type {
  aiDecisions,
  alerts,
  drivers,
  integrationOutbox,
  locationPings,
  materials,
  notifications,
  otpCodes,
  plateReads,
  points,
  routes,
  sms,
  staffUsers,
  stockMovements,
  supplierStats,
  suppliers,
  vehicles,
  visitEvents,
  visits,
  waybills,
  weighings,
} from './schema';

export type PointRow = typeof points.$inferSelect;
export type NewPointRow = typeof points.$inferInsert;

export type MaterialRow = typeof materials.$inferSelect;
export type NewMaterialRow = typeof materials.$inferInsert;

export type RouteRow = typeof routes.$inferSelect;
export type NewRouteRow = typeof routes.$inferInsert;

export type SupplierRow = typeof suppliers.$inferSelect;
export type NewSupplierRow = typeof suppliers.$inferInsert;

export type StaffUserRow = typeof staffUsers.$inferSelect;
export type NewStaffUserRow = typeof staffUsers.$inferInsert;

export type DriverRow = typeof drivers.$inferSelect;
export type NewDriverRow = typeof drivers.$inferInsert;

export type OtpRow = typeof otpCodes.$inferSelect;
export type NewOtpRow = typeof otpCodes.$inferInsert;

export type VehicleRow = typeof vehicles.$inferSelect;
export type NewVehicleRow = typeof vehicles.$inferInsert;

export type WaybillRow = typeof waybills.$inferSelect;
export type NewWaybillRow = typeof waybills.$inferInsert;

export type VisitRow = typeof visits.$inferSelect;
export type NewVisitRow = typeof visits.$inferInsert;

export type VisitEventRow = typeof visitEvents.$inferSelect;
export type NewVisitEventRow = typeof visitEvents.$inferInsert;

export type PingRow = typeof locationPings.$inferSelect;
export type NewPingRow = typeof locationPings.$inferInsert;

export type WeighingRow = typeof weighings.$inferSelect;
export type NewWeighingRow = typeof weighings.$inferInsert;

export type PlateReadRow = typeof plateReads.$inferSelect;
export type NewPlateReadRow = typeof plateReads.$inferInsert;

export type AlertRow = typeof alerts.$inferSelect;
export type NewAlertRow = typeof alerts.$inferInsert;

export type AiDecisionRow = typeof aiDecisions.$inferSelect;
export type NewAiDecisionRow = typeof aiDecisions.$inferInsert;

export type NotificationRow = typeof notifications.$inferSelect;
export type NewNotificationRow = typeof notifications.$inferInsert;

export type SmsRow = typeof sms.$inferSelect;
export type NewSmsRow = typeof sms.$inferInsert;

export type StockMovementRow = typeof stockMovements.$inferSelect;
export type NewStockMovementRow = typeof stockMovements.$inferInsert;

export type SupplierStatsRow = typeof supplierStats.$inferSelect;
export type NewSupplierStatsRow = typeof supplierStats.$inferInsert;

export type OutboxRow = typeof integrationOutbox.$inferSelect;
export type NewOutboxRow = typeof integrationOutbox.$inferInsert;

/** Вставка с необязательным id: репозиторий сгенерирует его сам (newId). */
export type WithOptionalId<T extends { id: string }> = Omit<T, 'id'> & { id?: string };
