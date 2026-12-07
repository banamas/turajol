import { beforeAll, describe, expect, it } from 'vitest';
import { HOUR, MINUTE } from '@tz/shared';
import {
  aiDecisionsRepo,
  alertsRepo,
  clearOperationalData,
  driversRepo,
  materialsRepo,
  notificationsRepo,
  otpRepo,
  outboxRepo,
  pingsRepo,
  plateReadsRepo,
  routesRepo,
  smsRepo,
  stockMovementsRepo,
  supplierStatsRepo,
  vehiclesRepo,
  visitEventsRepo,
  visitsRepo,
  waybillsRepo,
  weighingsRepo,
} from '../../src/db/repos';
import { BIASED_SUPPLIER_ID } from '../../src/db/seed/history';
import { MATERIALS } from '../../src/db/seed/world';
import { countRows, NOW, seededDb, type SeededDb } from './helpers';

const OPERATIONAL_TABLES = [
  'visits',
  'visit_events',
  'location_pings',
  'weighings',
  'plate_reads',
  'ai_decisions',
  'alerts',
  'notifications',
  'sms',
  'stock_movements',
  'integration_outbox',
  'waybills',
] as const;

let h: SeededDb;
let today: number;
let historyCounts: Record<string, number>;

/** Имитирует демо-день: всё, что делают сервисы и симулятор, плюс «обучение» на рейсах. */
function simulateDemoDay(): void {
  const driver = driversRepo.getById(h.db, 'drv_demo')!;
  const vehicle = vehiclesRepo.listByDriver(h.db, driver.id)[0]!;
  const wb = waybillsRepo.create(h.db, {
    kind: 'paper',
    number: 'ТТН-DEMO',
    supplierId: 'sup_clay2',
    materialId: 'clay',
    plate: vehicle.plate,
    driverId: driver.id,
    declaredNetKg: 24000,
    issuedAt: NOW,
    status: 'in_transit',
  });
  const seq = visitsRepo.nextSeq(h.db);
  const visit = visitsRepo.insert(h.db, {
    id: 'vis_today',
    seq,
    status: 'weigh_in',
    direction: 'inbound',
    channel: 'app',
    plate: vehicle.plate,
    vehicleType: vehicle.type,
    driverId: driver.id,
    materialId: 'clay',
    supplierId: 'sup_clay2',
    waybillId: wb.id,
    slotStart: today + 8 * HOUR,
    slotEnd: today + 8 * HOUR + 30 * MINUTE,
    priorityReasons: [],
    bookedAt: NOW,
    passCode: 'TZ-TODAY-0001',
    remindersSent: [],
    createdAt: NOW,
    updatedAt: NOW,
  });
  // Запись на завтра, сделанная сегодня, — тоже оперативная.
  visitsRepo.insert(h.db, {
    ...visit,
    id: 'vis_tomorrow',
    seq: seq + 1,
    status: 'booked',
    waybillId: null,
    slotStart: today + 34 * HOUR,
    slotEnd: today + 34 * HOUR + 30 * MINUTE,
    passCode: 'TZ-TMRW-0001',
  });
  const at = NOW + 10 * MINUTE;
  visitEventsRepo.append(h.db, {
    visitId: visit.id,
    at,
    type: 'status',
    actor: 'gate',
    data: { to: 'weigh_in' },
  });
  pingsRepo.insert(h.db, { visitId: visit.id, at, lat: 50.03, lon: 72.94 });
  weighingsRepo.insert(h.db, {
    visitId: visit.id,
    scaleId: 'wb1',
    at,
    kg: 40000,
    seq: 1,
    stable: true,
    operator: 'auto',
  });
  plateReadsRepo.insert(h.db, {
    at,
    cameraId: 'cam_gate1',
    gateId: 'gate1',
    source: 'camera',
    plate: vehicle.plate,
    raw: vehicle.plate,
    confidence: 0.95,
    matchedVisitId: visit.id,
    decision: 'auto_open',
    reason: 'match',
    latencyMs: 700,
  });
  aiDecisionsRepo.insert(h.db, {
    at,
    kind: 'call',
    status: 'applied',
    visitId: visit.id,
    reason: 'gate_free',
    params: {},
    by: 'ai',
  });
  alertsRepo.insert(h.db, {
    at,
    type: 'stock_low',
    severity: 'warning',
    status: 'open',
    materialId: 'limestone',
    params: {},
    dedupeKey: 'stock_low:limestone',
  });
  notificationsRepo.insert(h.db, { at, driverId: driver.id, visitId: visit.id, kind: 'called', params: {} });
  smsRepo.insert(h.db, {
    at,
    direction: 'out',
    phone: driver.phone,
    text: 'Проезжайте к КПП',
    channel: 'sim',
    status: 'sent',
  });
  outboxRepo.enqueue(h.db, { at, kind: 'onec_weighing', payload: { visitId: visit.id }, status: 'queued' });
  stockMovementsRepo.insert(h.db, {
    materialId: 'clay',
    at,
    deltaT: 24,
    reason: 'delivery',
    visitId: visit.id,
  });
  otpRepo.upsert(h.db, { phone: driver.phone, codeHash: 'x', expiresAt: at + 5 * MINUTE, sentAt: at });

  materialsRepo.adjustStock(h.db, 'limestone', -900);
  const north = supplierStatsRepo.get(h.db, BIASED_SUPPLIER_ID, 'limestone')!;
  supplierStatsRepo.upsert(h.db, {
    ...north,
    cusum: 0,
    nSinceReset: 0,
    sumXSinceReset: 0,
    lastAlarmAt: at,
    trips: north.trips + 4,
  });
  driversRepo.update(h.db, driver.id, { trips: driver.trips + 1, streak: driver.streak + 1 });
  routesRepo.updateLearning(h.db, 'route_sup_clay2', { kappa2: 0.05 });

  // Телефон жюри: аккаунт и машина созданы сегодня; заодно он закрепил за собой машину из сида.
  driversRepo.insert(h.db, { id: JURY_DRIVER_ID, phone: '+77015550001', name: 'Жюри', simulated: false, createdAt: NOW });
  vehiclesRepo.insert(h.db, {
    plate: JURY_PLATE,
    type: 'tipper_trailer',
    tareKg: 14000,
    maxPayloadKg: 25000,
    driverId: JURY_DRIVER_ID,
    createdAt: NOW,
  });
  vehiclesRepo.update(h.db, seededPlate, { driverId: JURY_DRIVER_ID });
  notificationsRepo.insert(h.db, { at, driverId: JURY_DRIVER_ID, visitId: null, kind: 'booked', params: {} });
}

const JURY_DRIVER_ID = 'drv_jury';
const JURY_PLATE = '347KTX02';
/** Машина симулированного водителя из сида, которую «перехватил» телефон жюри. */
let seededPlate: string;

beforeAll(() => {
  h = seededDb();
  today = h.seed.meta.historyTo;
  historyCounts = Object.fromEntries(OPERATIONAL_TABLES.map((t) => [t, countRows(h, t)]));
  seededPlate = driversRepo
    .list(h.db, { simulated: true })
    .flatMap((d) => vehiclesRepo.listByDriver(h.db, d.id))[0]!.plate;
});

describe('clearOperationalData', () => {
  it('удаляет всё сегодняшнее и сохраняет 14 дней истории', () => {
    simulateDemoDay();
    const northBefore = supplierStatsRepo.get(h.db, BIASED_SUPPLIER_ID, 'limestone');
    expect(northBefore?.lastAlarmAt).not.toBeNull();

    const result = clearOperationalData(h.db, { keepHistoryBefore: today });
    expect(result).toEqual({ deletedVisits: 2, deletedLiveDrivers: 1, restoredSnapshot: true });
    for (const t of OPERATIONAL_TABLES) expect(countRows(h, t), t).toBe(historyCounts[t]);
    expect(countRows(h, 'otp_codes')).toBe(0);
  });

  it('удаляет аккаунты жюри, но не демо-водителя из сида и не машины из сида', () => {
    expect(driversRepo.getById(h.db, JURY_DRIVER_ID)).toBeNull();
    expect(vehiclesRepo.get(h.db, JURY_PLATE)).toBeNull();
    expect(vehiclesRepo.get(h.db, seededPlate)).toMatchObject({ driverId: null });
    expect(driversRepo.getById(h.db, 'drv_demo')).not.toBeNull();
    expect(vehiclesRepo.listByDriver(h.db, 'drv_demo')).toHaveLength(1);
  });

  it('возвращает склад, CUSUM, статистику водителей и профили маршрутов к состоянию после сида', () => {
    for (const m of MATERIALS) expect(materialsRepo.getById(h.db, m.id)?.stockT).toBe(m.stockT);
    const north = supplierStatsRepo.get(h.db, BIASED_SUPPLIER_ID, 'limestone')!;
    expect(north.lastAlarmAt).toBeNull();
    expect(north.cusum).toBeGreaterThan(2);
    const fresh = seededDb();
    expect(driversRepo.getById(h.db, 'drv_demo')).toEqual(driversRepo.getById(fresh.db, 'drv_demo'));
    expect(routesRepo.getById(h.db, 'route_sup_clay2')).toEqual(
      routesRepo.getById(fresh.db, 'route_sup_clay2'),
    );
    fresh.sqlite.close();
  });

  it('нумерация рейсов продолжается после истории, повторный сброс безопасен', () => {
    expect(visitsRepo.nextSeq(h.db)).toBe(historyCounts.visits! + 1);
    expect(clearOperationalData(h.db, { keepHistoryBefore: today })).toMatchObject({
      deletedVisits: 0,
      deletedLiveDrivers: 0,
    });
    expect(countRows(h, 'visits')).toBe(historyCounts.visits);
  });
});
