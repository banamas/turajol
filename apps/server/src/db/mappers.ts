/**
 * Строки таблиц → DTO контракта (@tz/shared). Чистые функции + загрузчики «вида визита»
 * (визит со связанными водителем, контрагентом и накладной) — пачкой, без N+1 запросов.
 */
import type { I18nText, SiteDTO } from '@tz/shared';
import { pointLonLat } from './seed/site/layout';
import type {
  AiDecisionDTO,
  AlertDTO,
  DriverDTO,
  DriverNotificationDTO,
  MaterialDTO,
  PlantPointDTO,
  PlateReadDTO,
  RouteDTO,
  SmsDTO,
  StaffUserDTO,
  SupplierDTO,
  VehicleDTO,
  VisitDTO,
  VisitEventDTO,
  WaybillDTO,
} from '@tz/shared';
import { visitNumber } from '../core/ids';
import type { Db } from './client';
import * as driversRepo from './repos/drivers';
import * as suppliersRepo from './repos/suppliers';
import * as visitsRepo from './repos/visits';
import * as waybillsRepo from './repos/waybills';
import type {
  AiDecisionRow,
  AlertRow,
  DriverRow,
  MaterialRow,
  NotificationRow,
  PlateReadRow,
  PointRow,
  RouteRow,
  SmsRow,
  StaffUserRow,
  SupplierRow,
  VehicleRow,
  VisitEventRow,
  VisitRow,
  WaybillRow,
} from './types';

export type { VisitRow } from './types';

// ───────────────────────────── Справочники ─────────────────────────────

export function toMaterialDTO(row: MaterialRow): MaterialDTO {
  return {
    id: row.id,
    code: row.code,
    name: { ru: row.nameRu, kk: row.nameKk, en: row.nameEn },
    direction: row.direction,
    color: row.color,
    stockT: row.stockT,
    capacityT: row.capacityT,
    minStockT: row.minStockT,
    ratePerDayT: row.ratePerDayT,
    tolerancePct: row.tolerancePct,
    toleranceKg: row.toleranceKg,
    priceKztPerT: row.priceKztPerT,
    pointId: row.pointId,
  };
}

/** Название точки завода на трёх языках. */
export function pointName(row: PointRow): I18nText {
  return { ru: row.nameRu, kk: row.nameKk, en: row.nameEn };
}

/** Координаты точки берутся из ГИС-слоя площадки (единый источник геометрии), а не из таблицы. */
export function toPointDTO(row: PointRow, site: SiteDTO): PlantPointDTO {
  const at = pointLonLat(site, row.id) ?? site.gate;
  return {
    id: row.id,
    kind: row.kind,
    name: pointName(row),
    lat: at[1],
    lon: at[0],
    materialIds: row.materialIds,
  };
}

export function toSupplierDTO(row: SupplierRow): SupplierDTO {
  return {
    id: row.id,
    name: row.name,
    bin: row.bin,
    kind: row.kind,
    materialIds: row.materialIds,
    routeId: row.routeId,
    distanceKm: row.distanceKm,
  };
}

export function toRouteDTO(row: RouteRow): RouteDTO {
  return {
    id: row.id,
    name: row.name,
    polyline: row.polyline,
    lengthKm: row.lengthKm,
    typicalMinutes: row.typicalMinutes,
  };
}

export function toStaffUserDTO(row: StaffUserRow): StaffUserDTO {
  return { id: row.id, role: row.role, name: row.name };
}

// ───────────────────────────── Водители и машины ─────────────────────────────

/** Доля рейсов вовремя, %. У нового водителя рейсов нет — 0 (клиент показывает «новый водитель»). */
export function driverOnTimePct(row: Pick<DriverRow, 'trips' | 'onTimeTrips'>): number {
  return row.trips > 0 ? Math.round((row.onTimeTrips / row.trips) * 1000) / 10 : 0;
}

/** «Надёжный водитель»: 10+ рейсов, 90%+ вовремя и ни одной неявки за 30 дней. */
export const RELIABLE_MIN_TRIPS = 10;
export const RELIABLE_MIN_ON_TIME_PCT = 90;

export function isReliableDriver(row: Pick<DriverRow, 'trips' | 'onTimeTrips' | 'noShows30d'>): boolean {
  return (
    row.trips >= RELIABLE_MIN_TRIPS &&
    driverOnTimePct(row) >= RELIABLE_MIN_ON_TIME_PCT &&
    row.noShows30d === 0
  );
}

export function toDriverDTO(row: DriverRow): DriverDTO {
  return {
    id: row.id,
    phone: row.phone,
    name: row.name,
    lang: row.lang,
    rating: row.rating,
    trips: row.trips,
    onTimePct: driverOnTimePct(row),
    reliable: isReliableDriver(row),
    streak: row.streak,
    noShows30d: row.noShows30d,
    createdAt: row.createdAt,
  };
}

export function toVehicleDTO(row: VehicleRow): VehicleDTO {
  return { plate: row.plate, type: row.type, tareKg: row.tareKg, maxPayloadKg: row.maxPayloadKg };
}

export function toWaybillDTO(row: WaybillRow, supplierName: string): WaybillDTO {
  return {
    id: row.id,
    kind: row.kind,
    number: row.number,
    supplierId: row.supplierId,
    supplierName,
    materialId: row.materialId,
    plate: row.plate,
    declaredNetKg: row.declaredNetKg,
    issuedAt: row.issuedAt,
    status: row.status,
  };
}

// ───────────────────────────── Визит ─────────────────────────────

/** Всё, что нужно для VisitDTO, кроме позиции в очереди (её считает сервис очереди). */
export interface VisitView {
  visit: VisitRow;
  /** null только при нарушенной целостности — DTO тогда строится с пустыми полями водителя. */
  driver: DriverRow | null;
  supplier: SupplierRow | null;
  waybill: WaybillRow | null;
}

export function toVisitDTO(
  view: VisitView,
  queuePosition: number | null = null,
  parkingStall: number | null = null,
  queuePinned = false,
): VisitDTO {
  const { visit: v, driver, supplier, waybill } = view;
  return {
    id: v.id,
    number: visitNumber(v.seq),
    status: v.status,
    direction: v.direction,
    channel: v.channel,
    simulated: v.simulated,
    plate: v.plate,
    vehicleType: v.vehicleType,
    driverId: v.driverId,
    driverName: driver?.name ?? '',
    driverPhone: driver?.phone ?? '',
    driverLang: driver?.lang ?? 'ru',
    driverReliable: driver ? isReliableDriver(driver) : false,
    materialId: v.materialId,
    supplierId: v.supplierId,
    supplierName: supplier?.name ?? null,
    waybillId: v.waybillId,
    waybillNumber: waybill?.number ?? null,
    declaredNetKg: waybill?.declaredNetKg ?? null,
    slotStart: v.slotStart,
    slotEnd: v.slotEnd,
    originalSlotStart: v.originalSlotStart,
    priority: v.priority,
    priorityReasons: v.priorityReasons,
    eta: {
      at: v.etaAt,
      p10At: v.etaP10At,
      p90At: v.etaP90At,
      pLate: v.etaPLate,
      distanceKm: v.etaDistanceKm,
      speedKmh: v.etaSpeedKmh,
      lat: v.etaLat,
      lon: v.etaLon,
      source: v.etaSource,
      trafficFactor: v.etaTraffic,
      stopped: v.etaStopped,
      updatedAt: v.etaUpdatedAt,
    },
    delayReportedMin: v.delayReportedMin,
    earlyReport: v.earlyReport,
    breakdownAt: v.breakdownAt,
    standby: v.standby,
    autoMoves: v.autoMoves,
    reweighRequestedAt: v.reweighRequestedAt,
    queuePosition,
    parkingStall,
    queuePinned,
    weighbridgeId: v.weighbridgeId,
    pointId: v.pointId,
    times: {
      bookedAt: v.bookedAt,
      confirmedAt: v.confirmedAt,
      departedAt: v.departedAt,
      arrivedAt: v.arrivedAt,
      calledAt: v.calledAt,
      gateInAt: v.gateInAt,
      weigh1At: v.weigh1At,
      processingAt: v.processingAt,
      weigh2At: v.weigh2At,
      gateOutAt: v.gateOutAt,
      cancelledAt: v.cancelledAt,
    },
    weights: {
      firstKg: v.weigh1Kg,
      secondKg: v.weigh2Kg,
      netKg: v.netKg,
      diffKg: v.diffKg,
      diffPct: v.diffPct,
      toleranceKg: v.toleranceKg,
      verdict: v.verdict,
    },
    holdReason: v.holdReason,
    passCode: v.passCode,
  };
}

/** Связанные строки для пачки визитов — тремя запросами на всю пачку. */
export function loadVisitViews(db: Db, rows: readonly VisitRow[]): VisitView[] {
  if (rows.length === 0) return [];
  const driverById = new Map(
    driversRepo.listByIds(db, unique(rows.map((v) => v.driverId))).map((d) => [d.id, d]),
  );
  const supplierById = new Map(suppliersRepo.list(db).map((s) => [s.id, s]));
  const waybillIds = unique(rows.flatMap((v) => (v.waybillId ? [v.waybillId] : [])));
  const waybillById = new Map(waybillsRepo.listByIds(db, waybillIds).map((w) => [w.id, w]));
  return rows.map((visit) => ({
    visit,
    driver: driverById.get(visit.driverId) ?? null,
    supplier: visit.supplierId ? (supplierById.get(visit.supplierId) ?? null) : null,
    waybill: visit.waybillId ? (waybillById.get(visit.waybillId) ?? null) : null,
  }));
}

export function getVisitView(db: Db, id: string): VisitView | null {
  const visit = visitsRepo.getById(db, id);
  return visit ? loadVisitViews(db, [visit])[0]! : null;
}

// ───────────────────────────── События, ИИ, тревоги, уведомления ─────────────────────────────

export function toVisitEventDTO(row: VisitEventRow): VisitEventDTO {
  return { id: row.id, visitId: row.visitId, at: row.at, type: row.type, actor: row.actor, data: row.data };
}

/** visit — для номера рейса и госномера в журнале решений; null — визит уже удалён (сброс демо). */
export function toAiDecisionDTO(
  row: AiDecisionRow,
  visit: Pick<VisitRow, 'seq' | 'plate'> | null,
): AiDecisionDTO {
  return {
    id: row.id,
    at: row.at,
    kind: row.kind,
    status: row.status,
    visitId: row.visitId,
    visitNumber: visit ? visitNumber(visit.seq) : '—',
    plate: visit?.plate ?? '',
    fromSlotStart: row.fromSlotStart,
    toSlotStart: row.toSlotStart,
    reason: row.reason,
    params: row.params,
    by: row.by,
  };
}

/** Решения ИИ пачкой: визиты подгружаются одним запросом. */
export function loadAiDecisionDTOs(db: Db, rows: readonly AiDecisionRow[]): AiDecisionDTO[] {
  const visitById = new Map(
    visitsRepo.listByIds(db, unique(rows.map((r) => r.visitId))).map((v) => [v.id, v]),
  );
  return rows.map((r) => toAiDecisionDTO(r, visitById.get(r.visitId) ?? null));
}

export function toAlertDTO(row: AlertRow): AlertDTO {
  return {
    id: row.id,
    at: row.at,
    type: row.type,
    severity: row.severity,
    status: row.status,
    visitId: row.visitId,
    plate: row.plate,
    materialId: row.materialId,
    supplierId: row.supplierId,
    params: row.params,
    ackBy: row.ackBy,
    ackAt: row.ackAt,
  };
}

export function toNotificationDTO(row: NotificationRow): DriverNotificationDTO {
  return {
    id: row.id,
    at: row.at,
    driverId: row.driverId,
    visitId: row.visitId,
    kind: row.kind,
    params: row.params,
    read: row.read,
  };
}

export function toSmsDTO(row: SmsRow): SmsDTO {
  return {
    id: row.id,
    at: row.at,
    direction: row.direction,
    phone: row.phone,
    text: row.text,
    channel: row.channel,
    status: row.status,
    visitId: row.visitId,
  };
}

/** distance в БД — вещественное (взвешенный Левенштейн), в контракте — целое: округляем. */
export function toPlateReadDTO(row: PlateReadRow): PlateReadDTO {
  return {
    id: row.id,
    at: row.at,
    cameraId: row.cameraId,
    gateId: row.gateId,
    plate: row.plate,
    raw: row.raw,
    confidence: row.confidence,
    matchedVisitId: row.matchedVisitId,
    matchedPlate: row.matchedPlate,
    distance: row.distance === null ? null : Math.round(row.distance),
    decision: row.decision,
    reason: row.reason,
    latencyMs: row.latencyMs,
    snapshot: row.snapshot ?? null,
  };
}

function unique(values: readonly string[]): string[] {
  return [...new Set(values)];
}
