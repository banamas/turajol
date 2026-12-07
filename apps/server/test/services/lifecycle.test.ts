/**
 * Полный рейс через сервисы, как на демо: запись → «Выехал» → GPS по маршруту → геозона →
 * вызов ИИ → камера → шлагбаум → весы сами фиксируют брутто → разгрузка → тара → нетто и вердикт →
 * выезд → документ в 1С. Плюс расхождение веса: тревога, задержание и выпуск диспетчером.
 */
import { afterEach, describe, expect, it } from 'vitest';
import { MINUTE } from '@tz/shared';
import { materialsRepo, notificationsRepo, outboxRepo, routesRepo, waybillsRepo } from '../../src/db/repos';
import { pointAlongPolyline, preparePolyline } from '../../src/domain/geo';
import type { Actor } from '../../src/services';
import { createHarness, flushPromises, smsTo, type Harness } from './harness';

const PHONE = '+77015550001';
const PLATE = '347KTX02';
const DISPATCHER: Actor = { kind: 'staff', userId: 'staff_dispatcher', role: 'dispatcher' };

let h: Harness;
afterEach(() => h.close());

function registerDriver(phone = PHONE): { driverId: string; actor: Actor } {
  const s = h.services;
  const { demoCode } = s.auth.requestCode(phone);
  const { driver } = s.auth.verifyCode({ phone, code: demoCode!, name: 'Тестовый водитель', lang: 'ru' });
  s.driver.addVehicle(driver.id, { plate: '347 KTX 02', type: 'dump_truck' });
  return { driverId: driver.id, actor: { kind: 'driver', driverId: driver.id } };
}

/** Открытая э-ТТН на машину — как её выписал бы поставщик. */
function issueEttn(driverId: string, declaredNetKg: number, number = 'ЭТТН-000777') {
  return waybillsRepo.create(h.db, {
    kind: 'ettn',
    number,
    supplierId: 'sup_clay2',
    materialId: 'clay',
    plate: PLATE,
    driverId,
    declaredNetKg,
    issuedAt: h.clock.now(),
    status: 'issued',
    visitId: null,
  });
}

function book(driverId: string, actor: Actor, slot: string, waybillId: string | null = null) {
  return h.services.driver.book(
    driverId,
    { plate: PLATE, materialId: 'clay', supplierId: 'sup_clay2', waybillId, slotStart: h.at(slot) },
    actor,
  );
}

describe('полный рейс', () => {
  it('запись → GPS → прибытие → вызов → номер → весы → нетто → выезд → 1С', async () => {
    h = createHarness({ aiMode: 'auto' });
    const s = h.services;
    const { driverId, actor } = registerDriver();

    const { slots, etaAt } = s.booking.slots({ date: '2026-11-29', materialId: 'clay', supplierId: 'sup_clay2' }, driverId);
    expect(slots[0]?.recommended).toBe(true);
    expect(etaAt).not.toBeNull();

    const booked = book(driverId, actor, '08:30');
    expect(booked.status).toBe('booked');
    // Накладной на машину нет — рейс без неё: веса «по накладной» не придумываем.
    expect(booked.waybillId).toBeNull();
    expect(booked.waybillNumber).toBeNull();
    expect(booked.declaredNetKg).toBeNull();
    expect(smsTo(h, PHONE).some((t) => t.includes('08:30') && t.includes(booked.passCode))).toBe(true);

    expect(s.driver.depart(booked.id, actor).status).toBe('en_route');

    // GPS: по маршруту поставщика каждые 2 км, 2,5 мин между пингами.
    const route = routesRepo.getById(h.db, 'route_sup_clay2')!;
    const line = preparePolyline(route.polyline);
    let eta = null;
    for (let d = 0; d <= line.totalM; d += 2000) {
      h.advance(2.5 * MINUTE);
      const p = pointAlongPolyline(line, d);
      eta = s.driver.location(booked.id, { lat: p.lat, lon: p.lon, speedKmh: 48 }, actor).eta;
    }
    expect(eta?.source).toBe('gps');
    h.advance(2 * MINUTE);
    const [gateLon, gateLat] = s.bootstrap.bootstrap().site.gate;
    s.driver.location(booked.id, { lat: gateLat, lon: gateLon, speedKmh: 5 }, actor);
    const arrived = s.visits.get(booked.id);
    expect(arrived.status).toBe('arrived');
    expect(arrived.pointId).toBe('parking');
    // Машино-место закреплено за рейсом: то же в DTO водителя и при повторном запросе.
    const stall = s.visits.dto(booked.id).parkingStall;
    expect(stall).toBeGreaterThanOrEqual(1);
    expect(s.driver.current(driverId).visit?.parkingStall).toBe(stall);

    // Окно 08:30 открыто для въезда с 08:15: весы свободны — ИИ вызывает машину.
    h.clock.set(h.at('08:20'));
    s.planner.runOnce();
    expect(s.visits.get(booked.id).status).toBe('called');

    const read = s.gate.ingestAnpr({ cameraId: 'cam_gate1', plate: '347KTX02', confidence: 0.96 });
    expect(read).toMatchObject({ decision: 'auto_open', reason: 'match', matchedVisitId: booked.id });
    expect(read.latencyMs).toBeLessThan(3000);
    expect(h.barrier.commands).toContain('open');
    const atGate = s.visits.get(booked.id);
    // Проехал КПП — место на стоянке больше не его.
    expect(s.visits.dto(booked.id).parkingStall).toBeNull();
    expect(atGate.status).toBe('at_gate');
    const firstScale = s.weighing.assignedScaleOf(booked.id);
    expect(firstScale).toBe('wb1');

    // Первое взвешивание: вес держится — фиксируется сам, без оператора.
    h.scales.wb1.hold(36_000, 6);
    const weighIn = s.visits.get(booked.id);
    expect(weighIn).toMatchObject({ status: 'weigh_in', weigh1Kg: 36_000 });
    h.scales.wb1.hold(0, 2);
    expect(s.visits.get(booked.id).status).toBe('processing');

    h.advance(20 * MINUTE);
    s.dispatch.processingDone(booked.id, DISPATCHER);
    const secondScale = s.weighing.assignedScaleOf(booked.id)!;
    h.scales[secondScale as 'wb1' | 'wb2'].hold(13_500, 6);
    const weighOut = s.visits.dto(booked.id);
    expect(weighOut.status).toBe('weigh_out');
    // Сверять не с чем — нетто есть, вердикта и расхождения нет.
    expect(weighOut.weights).toMatchObject({ firstKg: 36_000, secondKg: 13_500, netKg: 22_500, verdict: null, diffKg: null });
    expect(materialsRepo.getById(h.db, 'clay')!.stockT).toBeCloseTo(1500 + 22.5, 1);

    const done = s.dispatch.completeExit(booked.id, { kind: 'sim' });
    expect(done.status).toBe('completed');
    expect(done.times.gateOutAt).not.toBeNull();

    expect(outboxRepo.countByStatus(h.db, 'queued')).toBe(1);
    await s.integration.deliver(h.clock.now());
    expect(h.onec.received().map((d) => d.id)).toEqual([booked.id]);
    expect(outboxRepo.countByStatus(h.db, 'sent')).toBe(1);

    const kinds = notificationsRepo.listByDriver(h.db, driverId).map((n) => n.kind);
    expect(kinds).toEqual(expect.arrayContaining(['booked', 'called', 'gate_passed', 'weighed', 'completed']));
    await flushPromises();
    expect(h.errors()).toEqual([]);
  });

  it('приписка в накладной: критичное расхождение → тревога с ₸, задержание, выпуск диспетчером', async () => {
    h = createHarness({ aiMode: 'auto' });
    const s = h.services;
    const { driverId, actor } = registerDriver();
    const waybill = waybillsRepo.create(h.db, {
      kind: 'ettn',
      number: 'ЭТТН-000123',
      supplierId: 'sup_clay2',
      materialId: 'clay',
      plate: PLATE,
      driverId,
      declaredNetKg: 25_000,
      issuedAt: h.clock.now(),
      status: 'issued',
      visitId: null,
    });
    expect(s.driver.waybills(driverId, PLATE).map((w) => w.id)).toEqual([waybill.id]);
    const visit = book(driverId, actor, '08:00', waybill.id);
    expect(visit.waybillNumber).toBe('ЭТТН-000123');

    s.demo.arrive(visit.id);
    s.planner.call(visit.id, DISPATCHER);
    s.gate.handleRead({ gateId: 'gate1', cameraId: 'browser', raw: '347 KTX 02', confidence: 0.9, source: 'webcam', recognitionMs: 400 });
    expect(s.visits.get(visit.id).status).toBe('at_gate');

    h.scales.wb1.hold(38_000, 6);
    h.scales.wb1.hold(0, 2);
    s.dispatch.processingDone(visit.id, DISPATCHER);
    // Нетто 23,5 т при заявленных 25 т: разница 1,5 т больше двух допусков глины (2 × 500 кг).
    h.scales.wb1.hold(14_500, 6);

    const held = s.visits.dto(visit.id);
    expect(held.status).toBe('hold');
    expect(held.holdReason).toBe('weight_discrepancy');
    expect(held.weights).toMatchObject({ netKg: 23_500, diffKg: 1_500, verdict: 'critical', toleranceKg: 500 });
    const alert = s.alerts.list('open').find((a) => a.type === 'weight_discrepancy');
    expect(alert).toMatchObject({ severity: 'critical', visitId: visit.id });
    expect(alert?.params.kzt).toBe(4_500);

    const released = s.dispatch.release(visit.id, DISPATCHER);
    expect(released.status).toBe('completed');
    expect(waybillsRepo.getById(h.db, waybill.id)!.status).toBe('delivered');
    await flushPromises();
    expect(h.errors()).toEqual([]);
  });

  it('«Не согласен с весом»: контрольное взвешивание на другой весовой и пересчёт', () => {
    h = createHarness({ aiMode: 'auto' });
    const s = h.services;
    const { driverId, actor } = registerDriver();
    issueEttn(driverId, 22_500);
    const visit = book(driverId, actor, '08:00');
    expect(visit.declaredNetKg).toBe(22_500);
    s.demo.arrive(visit.id);
    s.planner.call(visit.id, DISPATCHER);
    s.gate.handleRead({ gateId: 'gate1', cameraId: 'browser', raw: PLATE, confidence: 1, source: 'manual', recognitionMs: null });
    h.scales.wb1.hold(36_000, 6);
    h.scales.wb1.hold(0, 2);
    s.dispatch.processingDone(visit.id, DISPATCHER);
    h.scales.wb1.hold(13_900, 6);
    h.scales.wb1.hold(0, 2);
    expect(s.visits.get(visit.id).status).toBe('weigh_out');

    const disputed = s.driver.disputeWeight(visit.id, 'Весы врут', actor);
    expect(disputed.status).toBe('hold');
    expect(disputed.weighbridgeId).toBe('wb2');
    expect(s.alerts.list('open').some((a) => a.type === 'reweigh_request')).toBe(true);

    h.scales.wb2.hold(13_500, 6);
    const control = s.visits.dto(visit.id);
    expect(control.weights).toMatchObject({ secondKg: 13_500, netKg: 22_500, verdict: 'ok' });
    expect(s.dispatch.release(visit.id, DISPATCHER).status).toBe('completed');
  });

  it('без накладной: ни веса «по накладной», ни заготовки, которую отмена вернула бы в открытые', () => {
    h = createHarness({ aiMode: 'auto' });
    const s = h.services;
    const { driverId, actor } = registerDriver();
    const first = book(driverId, actor, '10:00');
    expect(first).toMatchObject({ waybillId: null, waybillNumber: null, declaredNetKg: null });
    expect(waybillsRepo.findOpenByPlate(h.db, PLATE)).toBeNull();

    s.driver.cancel(first.id, null, actor);
    // Отмена ничего не «переиздаёт»: открытых накладных на машину нет, новая запись — тоже без веса.
    expect(s.driver.waybills(driverId, PLATE)).toEqual([]);
    const again = book(driverId, actor, '11:00');
    expect(again).toMatchObject({ waybillId: null, declaredNetKg: null });

    // Настоящая э-ТТН после отмены снова открыта — водитель привяжет её к следующей записи.
    s.driver.cancel(again.id, null, actor);
    const ettn = issueEttn(driverId, 24_000);
    const withWaybill = book(driverId, actor, '12:00');
    expect(withWaybill).toMatchObject({ waybillId: ettn.id, declaredNetKg: 24_000 });
    s.driver.cancel(withWaybill.id, null, actor);
    expect(s.driver.waybills(driverId, PLATE).map((w) => w.id)).toEqual([ettn.id]);
    expect(book(driverId, actor, '13:00')).toMatchObject({ waybillId: ettn.id, declaredNetKg: 24_000 });
  });
});
