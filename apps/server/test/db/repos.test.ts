import { demoSite } from '../../src/db/seed/site/layout';
import { beforeAll, describe, expect, it } from 'vitest';
import {
  AiDecisionDTO,
  AlertDTO,
  DriverDTO,
  DriverNotificationDTO,
  HOUR,
  MaterialDTO,
  MINUTE,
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
import { isAppError } from '../../src/core/errors';
import {
  getVisitView,
  loadAiDecisionDTOs,
  loadVisitViews,
  toAlertDTO,
  toDriverDTO,
  toMaterialDTO,
  toNotificationDTO,
  toPlateReadDTO,
  toPointDTO,
  toRouteDTO,
  toSmsDTO,
  toStaffUserDTO,
  toSupplierDTO,
  toVehicleDTO,
  toVisitDTO,
  toVisitEventDTO,
  toWaybillDTO,
} from '../../src/db/mappers';
import {
  aiDecisionsRepo,
  alertsRepo,
  driversRepo,
  kvRepo,
  materialsRepo,
  notificationsRepo,
  otpRepo,
  outboxRepo,
  pingsRepo,
  plateReadsRepo,
  pointsRepo,
  routesRepo,
  smsRepo,
  staffUsersRepo,
  stockMovementsRepo,
  supplierStatsRepo,
  suppliersRepo,
  vehiclesRepo,
  visitEventsRepo,
  visitsRepo,
  waybillsRepo,
  weighingsRepo,
} from '../../src/db/repos';
import { getSettings, saveSettings } from '../../src/db/settings';
import type { NewVisitRow, VisitRow } from '../../src/db/types';
import { NOW, seededDb, type SeededDb } from './helpers';

let h: SeededDb;
let today: number;
const DEMO_DRIVER_ID = 'drv_demo';

/** Новый визит «сегодня» для демо-водителя. */
function makeVisit(overrides: Partial<NewVisitRow> = {}): VisitRow {
  const vehicle = vehiclesRepo.listByDriver(h.db, DEMO_DRIVER_ID)[0]!;
  const seq = visitsRepo.nextSeq(h.db);
  return visitsRepo.insert(h.db, {
    id: `vis_test_${seq}`,
    seq,
    status: 'booked',
    direction: 'inbound',
    channel: 'app',
    plate: vehicle.plate,
    vehicleType: vehicle.type,
    driverId: DEMO_DRIVER_ID,
    materialId: 'clay',
    supplierId: 'sup_clay2',
    slotStart: today + 10 * HOUR,
    slotEnd: today + 10 * HOUR + 30 * MINUTE,
    originalSlotStart: today + 10 * HOUR,
    priorityReasons: [],
    bookedAt: NOW,
    passCode: `TZ-TEST-${seq}`,
    remindersSent: [],
    createdAt: NOW,
    updatedAt: NOW,
    ...overrides,
  });
}

/** Код AppError, брошенной функцией (null — не бросила или бросила не AppError). */
function errorCode(fn: () => unknown): string | null {
  try {
    fn();
  } catch (err) {
    return isAppError(err) ? err.code : null;
  }
  return null;
}

beforeAll(() => {
  h = seededDb();
  today = h.seed.meta.historyTo;
});

describe('visitsRepo', () => {
  it('insert → getById / getByPassCode / nextSeq', () => {
    const before = visitsRepo.nextSeq(h.db);
    const v = makeVisit();
    expect(v.seq).toBe(before);
    expect(visitsRepo.nextSeq(h.db)).toBe(before + 1);
    expect(visitsRepo.getById(h.db, v.id)).toEqual(v);
    expect(visitsRepo.getByPassCode(h.db, v.passCode)?.id).toBe(v.id);
    expect(visitsRepo.getById(h.db, 'missing')).toBeNull();
  });

  it('findActiveByPlate: машина на территории важнее будущей записи', () => {
    const plate = vehiclesRepo.listByDriver(h.db, DEMO_DRIVER_ID)[0]!.plate;
    const future = makeVisit({ slotStart: today + 20 * HOUR, slotEnd: today + 20 * HOUR + 30 * MINUTE });
    const onSite = makeVisit({ status: 'weigh_in', slotStart: today + 30 * HOUR });
    expect(visitsRepo.findActiveByPlate(h.db, plate)?.id).toBe(onSite.id);
    expect(visitsRepo.listActiveByPlate(h.db, plate).map((v) => v.id)).toContain(future.id);
    expect(visitsRepo.findActiveByPlate(h.db, '000AAA01')).toBeNull();
  });

  it('listActive / listByRange / listForSlotRange / listByDriver', () => {
    const v = makeVisit({ slotStart: today + 12 * HOUR, slotEnd: today + 12 * HOUR + 30 * MINUTE });
    expect(visitsRepo.listActive(h.db).map((x) => x.id)).toContain(v.id);
    const todays = visitsRepo.listByRange(h.db, today, today + 24 * HOUR);
    expect(todays.map((x) => x.id)).toContain(v.id);
    expect(todays.every((x) => x.status !== 'completed')).toBe(true);
    const yesterday = visitsRepo.listByRange(h.db, today - 24 * HOUR, today);
    expect(yesterday.length).toBeGreaterThan(50);
    const slot = visitsRepo.listForSlotRange(h.db, today + 12 * HOUR, today + 12 * HOUR + 30 * MINUTE, [
      'booked',
    ]);
    expect(slot.map((x) => x.id)).toEqual([v.id]);
    expect(visitsRepo.listForSlotRange(h.db, today + 12 * HOUR, today + 13 * HOUR, ['completed'])).toEqual(
      [],
    );
    const history = visitsRepo.listByDriver(h.db, DEMO_DRIVER_ID, { limit: 5 });
    expect(history).toHaveLength(5);
    expect(history[0]!.slotStart!).toBeGreaterThanOrEqual(history[1]!.slotStart!);
  });

  it('update меняет поля и бросает not_found для несуществующего', () => {
    const v = makeVisit();
    const updated = visitsRepo.update(h.db, v.id, {
      status: 'en_route',
      departedAt: NOW + MINUTE,
      updatedAt: NOW + MINUTE,
    });
    expect(updated.status).toBe('en_route');
    expect(updated.departedAt).toBe(NOW + MINUTE);
    expect(errorCode(() => visitsRepo.update(h.db, 'missing', { updatedAt: NOW }))).toBe('not_found');
  });

  it('listRecentTares: тара из истории — около тары машины', () => {
    const vehicle = vehiclesRepo.listByDriver(h.db, DEMO_DRIVER_ID)[0]!;
    const tares = visitsRepo.listRecentTares(h.db, vehicle.plate, 10);
    expect(tares.length).toBeGreaterThan(5);
    for (const t of tares) expect(Math.abs(t - vehicle.tareKg)).toBeLessThan(250);
  });

  it('работает внутри транзакции и откатывается при ошибке', () => {
    const seq = visitsRepo.nextSeq(h.db);
    expect(() =>
      h.db.transaction((tx) => {
        visitsRepo.insert(tx, { ...makeVisitRowForTx(seq), id: 'vis_tx' });
        throw new Error('rollback');
      }),
    ).toThrow('rollback');
    expect(visitsRepo.getById(h.db, 'vis_tx')).toBeNull();
  });
});

function makeVisitRowForTx(seq: number): NewVisitRow {
  const vehicle = vehiclesRepo.listByDriver(h.db, DEMO_DRIVER_ID)[0]!;
  return {
    id: 'vis_tx',
    seq,
    status: 'booked',
    direction: 'inbound',
    channel: 'app',
    plate: vehicle.plate,
    vehicleType: vehicle.type,
    driverId: DEMO_DRIVER_ID,
    materialId: 'clay',
    priorityReasons: [],
    bookedAt: NOW,
    passCode: 'TZ-TX',
    remindersSent: [],
    createdAt: NOW,
    updatedAt: NOW,
  };
}

describe('журналы и связанные таблицы', () => {
  it('visitEventsRepo: append генерирует id, listByVisit — по времени', () => {
    const v = makeVisit();
    visitEventsRepo.append(h.db, {
      visitId: v.id,
      at: NOW + 2,
      type: 'status',
      actor: 'driver',
      data: { to: 'en_route' },
    });
    const first = visitEventsRepo.append(h.db, {
      visitId: v.id,
      at: NOW + 1,
      type: 'status',
      actor: 'ai',
      data: { to: 'booked' },
    });
    expect(first.id.startsWith('vev_')).toBe(true);
    expect(visitEventsRepo.listByVisit(h.db, v.id).map((e) => e.at)).toEqual([NOW + 1, NOW + 2]);
  });

  it('weighingsRepo и pingsRepo', () => {
    const v = makeVisit();
    expect(weighingsRepo.nextSeq(h.db, v.id)).toBe(1);
    weighingsRepo.insert(h.db, {
      visitId: v.id,
      scaleId: 'wb1',
      at: NOW,
      kg: 41000,
      seq: 1,
      stable: true,
      operator: 'auto',
    });
    expect(weighingsRepo.nextSeq(h.db, v.id)).toBe(2);
    expect(weighingsRepo.listByVisit(h.db, v.id)[0]!.manual).toBe(false);

    pingsRepo.insert(h.db, { visitId: v.id, at: NOW, lat: 50.1, lon: 72.9, speedKmh: 60 });
    pingsRepo.insert(h.db, { visitId: v.id, at: NOW + MINUTE, lat: 50.09, lon: 72.91, speedKmh: 58 });
    expect(pingsRepo.listByVisit(h.db, v.id)).toHaveLength(2);
    expect(pingsRepo.listByVisit(h.db, v.id, { since: NOW + 1 })).toHaveLength(1);
    expect(pingsRepo.latest(h.db, v.id)?.at).toBe(NOW + MINUTE);
  });

  it('waybillsRepo: findOpenByPlate находит свежую незакрытую накладную', () => {
    const plate = vehiclesRepo.listByDriver(h.db, DEMO_DRIVER_ID)[0]!.plate;
    const wb = waybillsRepo.create(h.db, {
      kind: 'ettn',
      number: 'ЭТТН-TEST',
      supplierId: 'sup_clay2',
      materialId: 'clay',
      plate,
      declaredNetKg: 24000,
      issuedAt: NOW,
      status: 'issued',
    });
    expect(waybillsRepo.findOpenByPlate(h.db, plate)?.id).toBe(wb.id);
    waybillsRepo.update(h.db, wb.id, { status: 'delivered' });
    expect(waybillsRepo.findOpenByPlate(h.db, plate)).toBeNull();
  });

  it('alertsRepo: дедупликация, список, обновление', () => {
    const a = alertsRepo.insert(h.db, {
      at: NOW,
      type: 'late_risk',
      severity: 'warning',
      status: 'open',
      params: { pLate: 0.9 },
      dedupeKey: 'late_risk:test',
    });
    expect(alertsRepo.findOpenByDedupeKey(h.db, 'late_risk:test')?.id).toBe(a.id);
    expect(alertsRepo.list(h.db, { statuses: ['open'], since: NOW }).map((x) => x.id)).toEqual([a.id]);
    alertsRepo.update(h.db, a.id, { status: 'resolved', resolvedAt: NOW + MINUTE });
    expect(alertsRepo.findOpenByDedupeKey(h.db, 'late_risk:test')).toBeNull();
  });

  it('aiDecisionsRepo: список с фильтрами и истёкшие предложения', () => {
    const v = makeVisit();
    const d = aiDecisionsRepo.insert(h.db, {
      at: NOW,
      kind: 'offer_earlier',
      status: 'offered',
      visitId: v.id,
      fromSlotStart: v.slotStart,
      toSlotStart: v.slotStart! - 30 * MINUTE,
      reason: 'slot_freed',
      params: {},
      by: 'ai',
      expiresAt: NOW + 5 * MINUTE,
    });
    expect(aiDecisionsRepo.list(h.db, { since: NOW, kinds: ['offer_earlier'] }).map((x) => x.id)).toEqual([
      d.id,
    ]);
    expect(aiDecisionsRepo.listExpiredOffers(h.db, NOW + MINUTE)).toEqual([]);
    expect(aiDecisionsRepo.listExpiredOffers(h.db, NOW + 5 * MINUTE).map((x) => x.id)).toEqual([d.id]);
    const dto = loadAiDecisionDTOs(h.db, [aiDecisionsRepo.getById(h.db, d.id)!])[0]!;
    expect(AiDecisionDTO.parse(dto).visitNumber).toMatch(/^ТЖ-\d{4}$/);
    expect(dto.plate).toBe(v.plate);
  });

  it('notificationsRepo: непрочитанные и отметка прочтения только своих', () => {
    const n1 = notificationsRepo.insert(h.db, {
      at: NOW,
      driverId: DEMO_DRIVER_ID,
      kind: 'booked',
      params: {},
    });
    notificationsRepo.insert(h.db, {
      at: NOW + 1,
      driverId: DEMO_DRIVER_ID,
      kind: 'reminder',
      params: { min: 30 },
    });
    expect(notificationsRepo.countUnread(h.db, DEMO_DRIVER_ID)).toBe(2);
    notificationsRepo.markRead(h.db, 'someone_else', [n1.id]);
    expect(notificationsRepo.countUnread(h.db, DEMO_DRIVER_ID)).toBe(2);
    notificationsRepo.markRead(h.db, DEMO_DRIVER_ID, [n1.id]);
    expect(notificationsRepo.countUnread(h.db, DEMO_DRIVER_ID)).toBe(1);
    notificationsRepo.markRead(h.db, DEMO_DRIVER_ID);
    expect(notificationsRepo.countUnread(h.db, DEMO_DRIVER_ID)).toBe(0);
    expect(notificationsRepo.listByDriver(h.db, DEMO_DRIVER_ID)[0]!.kind).toBe('reminder');
  });

  it('smsRepo и outboxRepo: очереди по статусам', () => {
    const s = smsRepo.insert(h.db, {
      at: NOW,
      direction: 'out',
      phone: '+77000000001',
      text: 'Код: 1234',
      channel: 'sim',
      status: 'queued',
    });
    expect(smsRepo.listByStatus(h.db, 'queued').map((x) => x.id)).toEqual([s.id]);
    smsRepo.update(h.db, s.id, { status: 'sent', attempts: 1 });
    expect(smsRepo.countByStatus(h.db, 'sent')).toBe(1);
    expect(smsRepo.list(h.db, { phone: '+77000000001' })).toHaveLength(1);

    const o = outboxRepo.enqueue(h.db, {
      at: NOW,
      kind: 'onec_weighing',
      payload: { net: 24000 },
      status: 'queued',
    });
    expect(outboxRepo.countByStatus(h.db, 'queued')).toBe(1);
    expect(outboxRepo.lastSentAt(h.db)).toBeNull();
    outboxRepo.update(h.db, o.id, { status: 'sent', sentAt: NOW + 1000, attempts: 1 });
    expect(outboxRepo.lastSentAt(h.db)).toBe(NOW + 1000);
    expect(outboxRepo.listByStatus(h.db, 'queued')).toEqual([]);
  });

  it('plateReadsRepo: последнее прочтение на КПП и подтверждение оператором', () => {
    const r = plateReadsRepo.insert(h.db, {
      at: NOW,
      cameraId: 'cam_gate1',
      gateId: 'gate1',
      source: 'camera',
      plate: '245KZA02',
      raw: '245KZAO2',
      confidence: 0.7,
      decision: 'confirm',
      reason: 'low_confidence',
      latencyMs: 800,
    });
    expect(plateReadsRepo.latestForGate(h.db, 'gate1')?.id).toBe(r.id);
    const confirmed = plateReadsRepo.update(h.db, r.id, {
      decision: 'manual',
      reason: 'manual',
      distance: 0.3,
    });
    expect(PlateReadDTO.parse(toPlateReadDTO(confirmed)).distance).toBe(0);
  });
});

describe('справочники и состояние', () => {
  it('materialsRepo.adjustStock атомарно меняет остаток', () => {
    const before = materialsRepo.getById(h.db, 'coal')!.stockT;
    expect(materialsRepo.adjustStock(h.db, 'coal', -25.5)).toBeCloseTo(before - 25.5);
    materialsRepo.setStock(h.db, 'coal', before);
    expect(() => materialsRepo.adjustStock(h.db, 'nope', 1)).toThrow();
  });

  it('driversRepo / otpRepo / vehiclesRepo', () => {
    const d = driversRepo.getByPhone(h.db, '+77000000001')!;
    expect(d.id).toBe(DEMO_DRIVER_ID);
    expect(driversRepo.update(h.db, d.id, { lang: 'kk' }).lang).toBe('kk');
    driversRepo.update(h.db, d.id, { lang: 'ru' });
    expect(driversRepo.list(h.db, { simulated: false }).map((x) => x.id)).toEqual([DEMO_DRIVER_ID]);

    otpRepo.upsert(h.db, { phone: d.phone, codeHash: 'h1', expiresAt: NOW + 5 * MINUTE, sentAt: NOW });
    expect(otpRepo.incrementAttempts(h.db, d.phone)).toBe(1);
    otpRepo.upsert(h.db, {
      phone: d.phone,
      codeHash: 'h2',
      expiresAt: NOW + 10 * MINUTE,
      sentAt: NOW + MINUTE,
    });
    expect(otpRepo.get(h.db, d.phone)).toMatchObject({ codeHash: 'h2', attempts: 0 });
    otpRepo.remove(h.db, d.phone);
    expect(otpRepo.incrementAttempts(h.db, d.phone)).toBeNull();

    const v = vehiclesRepo.insert(h.db, {
      plate: '777ABC09',
      type: 'flatbed',
      tareKg: 14500,
      maxPayloadKg: 21000,
      driverId: d.id,
      createdAt: NOW,
    });
    expect(vehiclesRepo.listByDriver(h.db, d.id)).toHaveLength(2);
    expect(vehiclesRepo.update(h.db, v.plate, { tareKg: 14600 }).tareKg).toBe(14600);
  });

  it('supplierStatsRepo.upsert заменяет состояние', () => {
    const s = supplierStatsRepo.get(h.db, 'sup_coal', 'coal')!;
    supplierStatsRepo.upsert(h.db, { ...s, cusum: 1.25, trips: s.trips + 1 });
    expect(supplierStatsRepo.get(h.db, 'sup_coal', 'coal')).toMatchObject({
      cusum: 1.25,
      trips: s.trips + 1,
    });
    supplierStatsRepo.upsert(h.db, s);
    expect(supplierStatsRepo.get(h.db, 'sup_new', 'coal')).toBeNull();
  });

  it('stockMovementsRepo.sumByMaterial суммирует за интервал', () => {
    const from = today - 24 * HOUR;
    const sums = stockMovementsRepo.sumByMaterial(h.db, { from, to: today });
    expect(sums.size).toBe(7);
    const coal = stockMovementsRepo.list(h.db, { materialId: 'coal', from, to: today });
    expect(sums.get('coal')).toBeCloseTo(coal.reduce((s, m) => s + m.deltaT, 0));
  });

  it('staffUsersRepo, kvRepo, routesRepo.updateLearning', () => {
    expect(staffUsersRepo.findByRole(h.db, 'dispatcher')?.name).toBe('Айгерим Сейтова');
    kvRepo.set(h.db, 'demo.state', { speed: 10 });
    expect(kvRepo.get(h.db, 'demo.state')).toEqual({ speed: 10 });
    kvRepo.remove(h.db, 'demo.state');
    expect(kvRepo.get(h.db, 'demo.state')).toBeNull();
    const route = routesRepo.getById(h.db, 'route_sup_north')!;
    const updated = routesRepo.updateLearning(h.db, route.id, { kappa2: 0.02 });
    expect(updated.kappa2).toBe(0.02);
    expect(updated.polyline).toEqual(route.polyline);
    routesRepo.updateLearning(h.db, route.id, { kappa2: route.kappa2 });
  });

  it('настройки: частичное сохранение и проверка схемы', () => {
    const saved = saveSettings(h.db, { aiMode: 'suggest' });
    expect(saved.aiMode).toBe('suggest');
    expect(getSettings(h.db).aiMode).toBe('suggest');
    expect(errorCode(() => saveSettings(h.db, { slotMinutes: 0.5 }))).toBe('validation');
    expect(getSettings(h.db).slotMinutes).toBe(30);
    saveSettings(h.db, { aiMode: 'auto' });
  });
});

describe('мапперы → DTO контракта', () => {
  it('справочники проходят zod-схемы @tz/shared', () => {
    for (const m of materialsRepo.list(h.db)) MaterialDTO.parse(toMaterialDTO(m));
    for (const p of pointsRepo.list(h.db)) PlantPointDTO.parse(toPointDTO(p, demoSite()));
    for (const s of suppliersRepo.list(h.db)) SupplierDTO.parse(toSupplierDTO(s));
    for (const r of routesRepo.list(h.db)) RouteDTO.parse(toRouteDTO(r));
    for (const u of staffUsersRepo.list(h.db)) StaffUserDTO.parse(toStaffUserDTO(u));
    for (const v of vehiclesRepo.list(h.db)) VehicleDTO.parse(toVehicleDTO(v));
  });

  it('водитель: процент вовремя и «надёжный»', () => {
    const demo = toDriverDTO(driversRepo.getById(h.db, DEMO_DRIVER_ID)!);
    expect(DriverDTO.parse(demo)).toEqual(demo);
    expect(demo.onTimePct).toBe(100);
    expect(demo.reliable).toBe(true);
    const all = driversRepo.list(h.db).map(toDriverDTO);
    expect(all.some((d) => !d.reliable)).toBe(true);
  });

  it('визиты истории и сегодняшний визит дают валидный VisitDTO', () => {
    const rows = visitsRepo.listByRange(h.db, today - 24 * HOUR, today + 24 * HOUR);
    const dtos = loadVisitViews(h.db, rows).map((view) => toVisitDTO(view));
    for (const dto of dtos) VisitDTO.parse(dto);
    const completed = dtos.find((d) => d.status === 'completed' && d.waybillNumber !== null)!;
    expect(completed.number).toMatch(/^ТЖ-\d{4}$/);
    expect(completed.declaredNetKg).toBeGreaterThan(0);
    expect(completed.supplierName).not.toBe('');
    // Названия видит водитель: без служебной пометки «(демо)».
    expect(completed.supplierName).not.toContain('(демо)');
    expect(completed.weights.netKg).toBeGreaterThan(0);

    const fresh = makeVisit();
    const view = getVisitView(h.db, fresh.id)!;
    const dto = toVisitDTO(view, 3);
    expect(VisitDTO.parse(dto).queuePosition).toBe(3);
    expect(dto.driverName).toBe('Даурен Есимов');
    expect(dto.waybillId).toBeNull();
    expect(getVisitView(h.db, 'missing')).toBeNull();
  });

  it('журнал, тревоги, уведомления, SMS, накладные, распознавания', () => {
    const v = visitsRepo.listByRange(h.db, today - 24 * HOUR, today).find((x) => x.status === 'completed')!;
    for (const e of visitEventsRepo.listByVisit(h.db, v.id)) VisitEventDTO.parse(toVisitEventDTO(e));
    for (const a of alertsRepo.list(h.db, { limit: 50 })) AlertDTO.parse(toAlertDTO(a));
    for (const n of notificationsRepo.listByDriver(h.db, DEMO_DRIVER_ID))
      DriverNotificationDTO.parse(toNotificationDTO(n));
    for (const s of smsRepo.list(h.db)) SmsDTO.parse(toSmsDTO(s));
    for (const r of plateReadsRepo.list(h.db, { limit: 50 })) PlateReadDTO.parse(toPlateReadDTO(r));
    const wb = waybillsRepo.getById(h.db, v.waybillId!)!;
    expect(WaybillDTO.parse(toWaybillDTO(wb, 'Поставщик')).supplierName).toBe('Поставщик');
  });
});
