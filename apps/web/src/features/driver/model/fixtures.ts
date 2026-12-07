/**
 * Заготовки данных для юнит-тестов модели водителя (в приложении не используются).
 * Время — фиксированное «сегодня 08:00» по заводу (UTC+5), чтобы тесты не зависели от часов машины.
 */
import { HOUR, type DriverNotificationDTO, type VisitDTO } from '@tz/shared';

export const OFFSET_MIN = 300;
/** 29.11.2026 08:00 по заводу (03:00 UTC). */
export const T0 = Date.UTC(2026, 10, 29, 3, 0);

export function makeVisit(overrides: Partial<VisitDTO> = {}): VisitDTO {
  return {
    id: 'vis_1',
    number: 'ТЖ-0142',
    status: 'booked',
    direction: 'inbound',
    channel: 'app',
    simulated: false,
    plate: '347KTX02',
    vehicleType: 'dump_truck',
    driverId: 'drv_1',
    driverName: 'Ерлан',
    driverPhone: '+77011234567',
    driverLang: 'ru',
    driverReliable: false,
    materialId: 'clay',
    supplierId: 'sup_clay2',
    supplierName: 'Глиняный карьер №2 (демо)',
    waybillId: null,
    waybillNumber: null,
    declaredNetKg: null,
    slotStart: T0 + 2 * HOUR,
    slotEnd: T0 + 2.5 * HOUR,
    originalSlotStart: T0 + 2 * HOUR,
    priority: 0,
    priorityReasons: [],
    eta: {
      at: null,
      p10At: null,
      p90At: null,
      pLate: null,
      distanceKm: null,
      speedKmh: null,
      lat: null,
      lon: null,
      source: 'none',
      trafficFactor: null,
      stopped: false,
      updatedAt: null,
    },
    delayReportedMin: null,
    earlyReport: false,
    breakdownAt: null,
    standby: false,
    autoMoves: 0,
    reweighRequestedAt: null,
    queuePosition: null,
    weighbridgeId: null,
    pointId: null,
    times: {
      bookedAt: T0 - HOUR,
      confirmedAt: null,
      departedAt: null,
      arrivedAt: null,
      calledAt: null,
      gateInAt: null,
      weigh1At: null,
      processingAt: null,
      weigh2At: null,
      gateOutAt: null,
      cancelledAt: null,
    },
    weights: {
      firstKg: null,
      secondKg: null,
      netKg: null,
      diffKg: null,
      diffPct: null,
      toleranceKg: null,
      verdict: null,
    },
    holdReason: null,
    passCode: 'TZ-7KQ4-M9XP',
    ...overrides,
  };
}

export function makeNotification(overrides: Partial<DriverNotificationDTO> = {}): DriverNotificationDTO {
  return {
    id: 'ntf_1',
    at: T0,
    driverId: 'drv_1',
    visitId: 'vis_1',
    kind: 'booked',
    params: {},
    read: false,
    ...overrides,
  };
}
