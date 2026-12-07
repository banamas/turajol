/**
 * Поток решений ИИ глазами диспетчера и водителя: подсказка «заехать раньше» живёт до решения
 * диспетчера, утверждение «раньше» для машины в пути уходит водителю предложением (F1),
 * сообщённое опоздание держит прогноз, поломка не мешает доехавшей машине, запись на завтра
 * переносится на завтра, окно перепроверяется при утверждении, сброс демо после полуночи.
 */
import { afterEach, describe, expect, it } from 'vitest';
import { DAY, MINUTE } from '@tz/shared';
import { AppError } from '../../src/core/errors';
import { notificationsRepo, routesRepo, visitsRepo } from '../../src/db/repos';
import { pointAlongPolyline, preparePolyline } from '../../src/domain/geo';
import type { Actor } from '../../src/services';
import { createHarness, type Harness } from './harness';

const DISPATCHER: Actor = { kind: 'staff', userId: 'staff_dispatcher', role: 'dispatcher' };

let h: Harness;
afterEach(() => h.close());

let phoneSeq = 0;
function driverWithTruck(plate: string): { driverId: string; actor: Actor } {
  const phone = `+7701666${String(1000 + phoneSeq++).slice(-4)}`;
  const { demoCode } = h.services.auth.requestCode(phone);
  const { driver } = h.services.auth.verifyCode({ phone, code: demoCode!, name: 'Водитель', lang: 'ru' });
  h.services.driver.addVehicle(driver.id, { plate, type: 'tipper_trailer' });
  return { driverId: driver.id, actor: { kind: 'driver', driverId: driver.id } };
}

function bookClay(d: { driverId: string; actor: Actor }, plate: string, slotStart: number) {
  return h.services.driver.book(
    d.driverId,
    { plate, materialId: 'clay', supplierId: 'sup_clay2', waybillId: null, slotStart },
    d.actor,
  );
}

function notificationKinds(driverId: string): string[] {
  return notificationsRepo.listByDriver(h.db, driverId).map((n) => n.kind);
}

function decisionsOf(visitId: string) {
  return h.services.decisions.list({ visitId });
}

/** Заполнить окно записями диспетчера (ему доступен резерв) до отказа. */
function fillWindow(slotStart: number): void {
  for (let i = 0; i < 20; i++) {
    try {
      h.services.dispatch.create(
        {
          plate: `${String(100 + i)}FIL09`,
          phone: `+7701777${String(1000 + i).slice(-4)}`,
          driverName: 'По звонку',
          materialId: 'clay',
          supplierId: 'sup_clay2',
          waybillId: null,
          slotStart,
          channel: 'call',
        },
        DISPATCHER,
      );
    } catch (err) {
      if (err instanceof AppError && err.code === 'slot_full') return;
      throw err;
    }
  }
  throw new Error('window never filled up');
}

describe('подсказки диспетчеру «заехать раньше»', () => {
  it('auto_safe: подсказка для машины на стоянке не истекает на следующем прогоне и применяется', () => {
    h = createHarness({ aiMode: 'auto_safe' });
    const d = driverWithTruck('111AAA09');
    const v = bookClay(d, '111AAA09', h.at('11:00'));
    h.services.demo.arrive(v.id);

    h.services.planner.runOnce();
    const suggested = decisionsOf(v.id).find((x) => x.kind === 'offer_earlier' && x.status === 'suggested');
    expect(suggested).toBeDefined();

    h.advance(MINUTE);
    h.services.planner.runOnce();
    h.advance(MINUTE);
    h.services.planner.runOnce();
    expect(h.services.decisions.list({ visitId: v.id }).find((x) => x.id === suggested!.id)?.status).toBe('suggested');

    const applied = h.services.planner.applyDecision(suggested!.id, DISPATCHER);
    expect(applied.status).toBe('applied');
    expect(h.services.visits.get(v.id).slotStart).toBe(suggested!.toSlotStart);
    // Окно поменял диспетчер — водитель узнаёт новое время.
    expect(notificationKinds(d.driverId).filter((k) => k === 'booked')).toHaveLength(2);
  });

  it('машина в пути: утверждение уходит водителю предложением, окно меняет только его согласие', () => {
    h = createHarness({ aiMode: 'auto_safe' });
    const d = driverWithTruck('222BBB09');
    const v = bookClay(d, '222BBB09', h.at('11:00'));
    h.services.driver.depart(v.id, d.actor);

    h.services.planner.runOnce();
    const suggested = decisionsOf(v.id).find((x) => x.kind === 'offer_earlier' && x.status === 'suggested');
    expect(suggested).toBeDefined();

    const forwarded = h.services.planner.applyDecision(suggested!.id, DISPATCHER);
    expect(forwarded).toMatchObject({ status: 'offered', by: 'staff_dispatcher' });
    expect(h.services.visits.get(v.id).slotStart).toBe(h.at('11:00'));
    expect(notificationKinds(d.driverId)).toContain('offer_earlier');

    const { visit, decision } = h.services.driver.offerRespond(v.id, suggested!.id, true, d.actor);
    expect(decision.status).toBe('applied');
    expect(visit.slotStart).toBe(suggested!.toSlotStart);
  });

  it('утверждение в заполненное с тех пор окно — решение устарело, окно визита не меняется', () => {
    h = createHarness({ aiMode: 'suggest' });
    const d = driverWithTruck('333CCC09');
    const v = bookClay(d, '333CCC09', h.at('09:00'));
    const { decision } = h.services.driver.delay(v.id, 120, d.actor);
    expect(decision?.status).toBe('suggested');

    fillWindow(decision!.toSlotStart!);
    expect(() => h.services.planner.applyDecision(decision!.id, DISPATCHER)).toThrowError(/No free places/);
    expect(decisionsOf(v.id).find((x) => x.id === decision!.id)?.status).toBe('expired');
    expect(h.services.visits.get(v.id).slotStart).toBe(h.at('09:00'));
  });

  it('отмена переноса, когда прежнее окно уже заняли, — отказ, перенос остаётся', () => {
    h = createHarness({ aiMode: 'suggest' });
    const d = driverWithTruck('444DDD09');
    const v = bookClay(d, '444DDD09', h.at('09:00'));
    const { decision } = h.services.driver.delay(v.id, 120, d.actor);
    h.services.planner.applyDecision(decision!.id, DISPATCHER);

    fillWindow(h.at('09:00'));
    expect(() => h.services.planner.revertDecision(decision!.id, DISPATCHER)).toThrowError(/No free places/);
    expect(h.services.visits.get(v.id).slotStart).toBe(decision!.toSlotStart);
  });
});

describe('сообщённое опоздание', () => {
  it('прогноз не раньше слов водителя: после переноса ИИ не предлагает вернуть старое окно', () => {
    h = createHarness({ aiMode: 'auto' });
    const d = driverWithTruck('555EEE09');
    const v = bookClay(d, '555EEE09', h.at('08:30'));
    h.services.driver.depart(v.id, d.actor);
    expect(h.services.visits.get(v.id).etaAt!).toBeLessThan(h.at('08:30'));

    const { visit, decision } = h.services.driver.delay(v.id, 60, d.actor);
    expect(decision).toMatchObject({ kind: 'move_later', status: 'applied' });
    expect(visit.eta.at!).toBeGreaterThanOrEqual(h.at('09:30'));

    for (let i = 0; i < 3; i++) {
      h.advance(MINUTE);
      h.services.planner.tick(h.clock.now());
    }
    expect(decisionsOf(v.id).some((x) => x.kind === 'offer_earlier')).toBe(false);
    expect(h.services.visits.get(v.id).etaAt!).toBeGreaterThanOrEqual(h.at('09:30'));
  });

  it('«Опаздываю» до выезда, потом «Выехал»: прогноз ведёт поездка, а не прежние слова', () => {
    h = createHarness({ aiMode: 'auto' });
    const d = driverWithTruck('565EEF09');
    const v = bookClay(d, '565EEF09', h.at('09:00'));
    h.clock.set(h.at('08:13'));
    const { decision } = h.services.driver.delay(v.id, 60, d.actor);
    expect(decision).toMatchObject({ kind: 'move_later', status: 'applied', toSlotStart: h.at('10:00') });

    h.clock.set(h.at('08:17'));
    const departed = h.services.driver.depart(v.id, d.actor);
    expect(departed.eta.at!).toBeLessThan(h.at('09:00'));
    expect(h.services.visits.get(v.id).etaState?.reportedArrivalAt ?? null).toBeNull();

    // GPS по маршруту: прогноз идёт за машиной, а не стоит на 10:00 (раньше было «Приедете 10:00»).
    const line = preparePolyline(routesRepo.getById(h.db, 'route_sup_clay2')!.polyline);
    let eta = departed.eta;
    for (let m = 0; m <= line.totalM * 0.7; m += 1500) {
      h.advance(2.5 * MINUTE);
      const p = pointAlongPolyline(line, m);
      eta = h.services.driver.location(v.id, { lat: p.lat, lon: p.lon, speedKmh: 40 }, d.actor).eta;
      expect(eta.at!).toBeLessThan(h.at('09:30'));
      expect(eta.p90At!).toBeLessThan(h.at('10:00'));
    }
    expect(eta.source).toBe('gps');
    // Фоновое уточнение тоже не возвращает старую границу.
    h.services.tracking.refresh(h.clock.now() + MINUTE);
    expect(h.services.visits.get(v.id).etaAt!).toBeLessThan(h.at('09:30'));
  });

  it('«Опаздываю» в пути: слова держат прогноз, пока GPS не покажет, что машина едет', () => {
    h = createHarness({ aiMode: 'auto' });
    const d = driverWithTruck('575EEG09');
    const v = bookClay(d, '575EEG09', h.at('08:30'));
    h.services.driver.depart(v.id, d.actor);
    const line = preparePolyline(routesRepo.getById(h.db, 'route_sup_clay2')!.polyline);
    const ping = (m: number) => {
      h.advance(2.5 * MINUTE);
      const p = pointAlongPolyline(line, m);
      return h.services.driver.location(v.id, { lat: p.lat, lon: p.lon, speedKmh: 40 }, d.actor).eta;
    };
    ping(0);

    h.services.driver.delay(v.id, 60, d.actor);
    const floorAt = h.at('09:30');
    // Проехал меньше порога — граница держится: может, впереди пробка, о которой GPS не знает.
    expect(ping(1000).at!).toBeGreaterThanOrEqual(floorAt);
    expect(h.services.visits.get(v.id).etaState?.reportedArrivalAt).toBe(floorAt);
    // Проехал 2+ км после слов — едет: прогноз снова по факту.
    const released = ping(2500);
    expect(released.at!).toBeLessThan(floorAt);
    expect(h.services.visits.get(v.id).etaState?.reportedArrivalAt ?? null).toBeNull();
  });

  it('перенос ждёт диспетчера — водителю не обещают «окно остаётся за вами»', () => {
    h = createHarness({ aiMode: 'suggest' });
    const d = driverWithTruck('666FFF09');
    const v = bookClay(d, '666FFF09', h.at('09:00'));
    h.services.driver.delay(v.id, 120, d.actor);
    // Повторное сообщение: подсказка та же, ответ — снова «ждёт утверждения».
    const again = h.services.driver.delay(v.id, 120, d.actor);
    expect(again.decision?.status).toBe('suggested');

    const acks = notificationsRepo.listByDriver(h.db, d.driverId).filter((n) => n.kind === 'delay_ack');
    expect(acks).toHaveLength(2);
    for (const ack of acks) expect(ack.params).toMatchObject({ slotKept: false, pending: true });
  });

  it('честное предупреждение с вечера о записи на завтра — новое окно завтра, а не режим ожидания', () => {
    h = createHarness({ aiMode: 'auto' });
    const d = driverWithTruck('777GGG09');
    const tomorrow8 = h.at('08:00') + DAY;
    const v = bookClay(d, '777GGG09', tomorrow8);
    h.clock.set(h.at('20:00'));

    const { visit, decision } = h.services.driver.delay(v.id, 60, d.actor);
    expect(decision).toMatchObject({ kind: 'move_later', reason: 'early_report', toSlotStart: tomorrow8 + 60 * MINUTE });
    expect(visit.standby).toBe(false);
    expect(visit.slotStart).toBe(tomorrow8 + 60 * MINUTE);
  });

  it('нажатие без сети: «заранее» считается от времени на телефоне', () => {
    h = createHarness({ aiMode: 'auto' });
    const d = driverWithTruck('888HHH09');
    const v = bookClay(d, '888HHH09', h.at('09:00'));
    h.clock.set(h.at('08:30'));
    // Нажал в 07:50 (за 70 мин до окна), сеть появилась в 08:30.
    const { visit } = h.services.driver.delay(v.id, 60, d.actor, h.at('07:50'));
    expect(visit.earlyReport).toBe(true);
    // Отметка из будущего не принимается.
    const w = bookClay(driverWithTruck('999JJJ09'), '999JJJ09', h.at('09:00'));
    expect(h.services.driver.depart(w.id, { kind: 'driver', driverId: w.driverId }, h.at('09:30')).times.departedAt).toBe(
      h.at('08:30'),
    );
  });
});

describe('вызов и «заехать раньше»', () => {
  const offerNotification = (driverId: string) =>
    notificationsRepo.listByDriver(h.db, driverId).find((n) => n.kind === 'offer_earlier');

  it('ИИ вызывает машину со стоянки — «раньше» ей в том же прогоне не предлагает', () => {
    h = createHarness({ aiMode: 'auto' });
    const d = driverWithTruck('171OFA09');
    const v = bookClay(d, '171OFA09', h.at('09:00'));
    h.clock.set(h.at('08:45'));
    h.services.demo.arrive(v.id);

    h.services.planner.runOnce();
    expect(h.services.visits.get(v.id).status).toBe('called');
    // Раньше рядом с вызовом висело «Можно заехать раньше 08:30–09:00» до самого конца рейса.
    expect(decisionsOf(v.id).filter((x) => x.kind === 'offer_earlier')).toEqual([]);
    expect(offerNotification(d.driverId)).toBeUndefined();
  });

  it('вызов закрывает открытое предложение: решение истекло, уведомление прочитано, ответ не принимается', () => {
    h = createHarness({ aiMode: 'auto' });
    const d = driverWithTruck('172OFB09');
    const v = bookClay(d, '172OFB09', h.at('09:30'));
    h.clock.set(h.at('08:35'));
    h.services.demo.arrive(v.id);
    h.services.planner.runOnce();
    const offer = decisionsOf(v.id).find((x) => x.kind === 'offer_earlier');
    expect(offer?.status).toBe('offered');
    expect(offerNotification(d.driverId)?.read).toBe(false);

    h.services.planner.call(v.id, DISPATCHER);
    expect(h.services.decisions.dto(h.services.decisions.get(offer!.id)).status).toBe('expired');
    expect(offerNotification(d.driverId)?.read).toBe(true);
    expect(() => h.services.planner.respondOffer(v.id, offer!.id, true, d.actor)).toThrow(AppError);
    expect(h.services.visits.get(v.id).slotStart).toBe(h.at('09:30'));
  });

  it('водитель ответил на предложение — его уведомление прочитано (и при ответе SMS)', () => {
    h = createHarness({ aiMode: 'auto' });
    const d = driverWithTruck('175OFE09');
    const v = bookClay(d, '175OFE09', h.at('09:30'));
    h.clock.set(h.at('08:35'));
    h.services.demo.arrive(v.id);
    h.services.planner.runOnce();
    const offer = decisionsOf(v.id).find((x) => x.kind === 'offer_earlier' && x.status === 'offered');
    expect(offer).toBeDefined();
    h.services.planner.respondOffer(v.id, offer!.id, true, d.actor);
    expect(offerNotification(d.driverId)?.read).toBe(true);
    expect(h.services.visits.get(v.id).slotStart).toBe(offer!.toSlotStart);
  });

  it('машина ушла со стоянки иначе (отмена) — предложение тоже закрыто', () => {
    h = createHarness({ aiMode: 'auto' });
    const d = driverWithTruck('173OFC09');
    const v = bookClay(d, '173OFC09', h.at('09:30'));
    h.clock.set(h.at('08:35'));
    h.services.demo.arrive(v.id);
    h.services.planner.runOnce();
    const offer = decisionsOf(v.id).find((x) => x.kind === 'offer_earlier' && x.status === 'offered');
    expect(offer).toBeDefined();

    h.services.driver.cancel(v.id, null, d.actor);
    expect(h.services.decisions.get(offer!.id).status).toBe('expired');
    expect(offerNotification(d.driverId)?.read).toBe(true);
  });

  it('«Опаздываю 60» и сразу «Выехал»: в пути ИИ не зовёт обратно в только что отданное окно; на стоянке — можно', () => {
    h = createHarness({ aiMode: 'auto' });
    const d = driverWithTruck('174OFD09');
    const v = bookClay(d, '174OFD09', h.at('09:00'));
    h.clock.set(h.at('08:12'));
    const { decision } = h.services.driver.delay(v.id, 60, d.actor);
    expect(decision).toMatchObject({ kind: 'move_later', status: 'applied', toSlotStart: h.at('10:00') });

    h.clock.set(h.at('08:15'));
    h.services.driver.depart(v.id, d.actor);
    const line = preparePolyline(routesRepo.getById(h.db, 'route_sup_clay2')!.polyline);
    for (let m = 0; m <= line.totalM * 0.8; m += 700) {
      h.advance(MINUTE);
      const p = pointAlongPolyline(line, m);
      h.services.driver.location(v.id, { lat: p.lat, lon: p.lon, speedKmh: 45 }, d.actor);
      h.services.planner.tick(h.clock.now());
    }
    expect(h.services.visits.get(v.id).status).toBe('en_route');
    // Прогноз говорит «успеет к 09:00», но водитель только что сам отказался от этого окна.
    expect(h.services.visits.get(v.id).etaAt!).toBeLessThan(h.at('09:00'));
    expect(decisionsOf(v.id).filter((x) => x.kind === 'offer_earlier')).toEqual([]);

    // Доехал до завода раньше, чем обещал, — теперь «раньше» уместно: машина уже здесь.
    h.services.demo.arrive(v.id);
    h.services.planner.runOnce();
    expect(decisionsOf(v.id).some((x) => x.kind === 'offer_earlier' && x.status === 'offered')).toBe(true);
  });
});

describe('поломка и приезд', () => {
  it('сломался, но доехал без «Устранил»: поломка закрыта, машину вызывают', () => {
    h = createHarness({ aiMode: 'auto_safe' });
    const d = driverWithTruck('121KKK09');
    const v = bookClay(d, '121KKK09', h.at('08:00'));
    h.services.driver.depart(v.id, d.actor);
    h.services.driver.breakdown(v.id, d.actor);
    expect(h.services.visits.get(v.id).slotStart).toBeNull();

    h.advance(30 * MINUTE);
    const arrived = h.services.demo.arrive(v.id);
    expect(arrived.breakdownAt).toBeNull();
    expect(arrived.priorityReasons).toContain('breakdown');
    expect(h.services.alerts.list('open').some((a) => a.type === 'breakdown' && a.visitId === v.id)).toBe(false);

    h.services.planner.runOnce();
    h.services.planner.runOnce();
    expect(h.services.visits.get(v.id).status).toBe('called');
  });
});

describe('водитель и его машина', () => {
  it('чужую машину с активной записью перехватить нельзя; накладные — только на свою машину', () => {
    h = createHarness({ aiMode: 'auto' });
    const a = driverWithTruck('347KTX02');
    bookClay(a, '347KTX02', h.at('10:00'));
    const b = driverWithTruck('131LLL09');
    expect(() => h.services.driver.addVehicle(b.driverId, { plate: '347KTX02', type: 'dump_truck' })).toThrowError(
      /another driver/,
    );
    expect(h.services.driver.vehicles(a.driverId).map((x) => x.plate)).toEqual(['347KTX02']);
    expect(() => h.services.driver.waybills(b.driverId, '347KTX02')).toThrowError(/another driver/);
    expect(h.services.driver.waybills(b.driverId, '141MMM09')).toEqual([]);
  });

  it('GPS после завершения рейса не принимается', () => {
    h = createHarness({ aiMode: 'auto' });
    const d = driverWithTruck('151NNN09');
    const v = bookClay(d, '151NNN09', h.at('12:00'));
    h.services.driver.cancel(v.id, null, d.actor);
    expect(() => h.services.driver.location(v.id, { lat: 50.1, lon: 72.9 }, d.actor)).toThrowError(/finished/);
  });
});

describe('КПП: машина без записи', () => {
  it('«Пропустить» после регистрации без записи — то же распознавание связывается с визитом', () => {
    h = createHarness({ aiMode: 'auto' });
    const s = h.services;
    const unknown = s.gate.handleRead({
      gateId: 'gate1',
      cameraId: 'cam_gate1',
      raw: '161PPP09',
      confidence: 0.93,
      source: 'camera',
      recognitionMs: 500,
    });
    const walkIn = s.dispatch.create(
      {
        plate: '161PPP09',
        phone: '+77015550161',
        driverName: 'Без записи',
        materialId: 'limestone',
        supplierId: 'sup_north',
        waybillId: null,
        slotStart: null,
        channel: 'walk_in',
      },
      DISPATCHER,
    );
    const confirmed = s.gate.confirm('gate1', unknown.read.id, walkIn.id, 'open', DISPATCHER);
    expect(confirmed.visit).toMatchObject({ id: walkIn.id, status: 'at_gate' });
    expect(confirmed.read).toMatchObject({ decision: 'manual', reason: 'operator_open', matchedVisitId: walkIn.id });
  });
});

describe('КПП: «камера не уверена в номере»', () => {
  const lowConfidenceAlerts = () => h.services.alerts.list('open').filter((a) => a.type === 'low_confidence_read');
  const dirtyRead = (raw: string) =>
    h.services.gate.handleRead({ gateId: 'gate1', cameraId: 'cam_gate1', raw, confidence: 0.5, source: 'camera', recognitionMs: 500 });

  it('охрана пропустила по распознаванию — тревога закрыта сама', () => {
    h = createHarness({ aiMode: 'auto' });
    const d = driverWithTruck('181LCA09');
    const v = bookClay(d, '181LCA09', h.at('08:00'));
    h.clock.set(h.at('07:55'));
    const read = dirtyRead('181LCA09');
    expect(read.read).toMatchObject({ decision: 'manual', reason: 'low_confidence', matchedVisitId: v.id });
    expect(lowConfidenceAlerts()).toHaveLength(1);

    h.services.gate.confirm('gate1', read.read.id, null, 'open', DISPATCHER);
    expect(h.services.visits.get(v.id).status).toBe('at_gate');
    expect(lowConfidenceAlerts()).toEqual([]);
  });

  it('охрана отказала — тревога тоже закрыта', () => {
    h = createHarness({ aiMode: 'auto' });
    const read = dirtyRead('919ZZZ09');
    expect(read.read).toMatchObject({ decision: 'manual', reason: 'low_confidence' });
    expect(lowConfidenceAlerts()).toHaveLength(1);
    h.services.gate.confirm('gate1', read.read.id, null, 'deny', DISPATCHER);
    expect(lowConfidenceAlerts()).toEqual([]);
  });

  it('машина проехала КПП по другому распознаванию (QR-пропуск) — сомнение в её номере снято', () => {
    h = createHarness({ aiMode: 'auto' });
    const d = driverWithTruck('182LCB09');
    const v = bookClay(d, '182LCB09', h.at('08:00'));
    h.clock.set(h.at('07:55'));
    dirtyRead('182LCB09');
    expect(lowConfidenceAlerts()).toHaveLength(1);
    const passed = h.services.gate.pass('gate1', h.services.visits.get(v.id).passCode);
    expect(passed.visit?.status ?? h.services.visits.get(v.id).status).toBe('at_gate');
    expect(lowConfidenceAlerts()).toEqual([]);
  });
});

describe('сброс демо', () => {
  it('часы ушли за полночь: вчерашние активные рейсы удалены, утро — сегодняшнее по заводу', () => {
    h = createHarness({ aiMode: 'auto' });
    const d = driverWithTruck('171RRR09');
    const v = bookClay(d, '171RRR09', h.at('10:00'));
    h.real.advance(h.at('09:00') - h.real.now());
    h.clock.set(h.at('01:00') + DAY);

    h.services.demo.reset();
    expect(visitsRepo.getById(h.db, v.id)).toBeNull();
    expect(h.clock.now()).toBe(h.at('07:40'));
  });
});
