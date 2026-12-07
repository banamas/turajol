/**
 * Каналы без приложения и операционные края: SMS-команды кнопочного телефона, неизвестный номер
 * на КПП и QR-пропуск, вход по коду с ограничениями, склад, отчёт смены, сброс демо.
 */
import { afterEach, describe, expect, it } from 'vitest';
import { HOUR } from '@tz/shared';
import { materialsRepo, smsRepo, visitsRepo } from '../../src/db/repos';
import type { Actor } from '../../src/services';
import { createHarness, flushPromises, smsTo, type Harness } from './harness';

const DISPATCHER: Actor = { kind: 'staff', userId: 'staff_dispatcher', role: 'dispatcher' };
const GATE: Actor = { kind: 'staff', userId: 'staff_gate', role: 'gate' };

let h: Harness;
afterEach(() => h.close());

describe('SMS-команды', () => {
  it('запись с кнопочного телефона: варианты → «1» → запись; «2 60» → перенос; «?» → статус', async () => {
    h = createHarness({ aiMode: 'auto' });
    const phone = '+77015550077';
    const s = h.services.smsCommands;

    const options = s.inbound(phone, 'ЗАПИСЬ 347KTX02 ГЛИНА').reply!;
    expect(options).toMatch(/^Выберите окно: 1\) \d\d:\d\d 2\) \d\d:\d\d 3\) \d\d:\d\d/);

    const booked = s.inbound(phone, '1').reply!;
    expect(booked).toMatch(/^ТЖ-\d{4}: окно/);
    const visit = visitsRepo.listActiveByPlate(h.db, '347KTX02')[0]!;
    expect(visit).toMatchObject({ channel: 'sms', status: 'booked', materialId: 'clay' });

    const late = s.inbound(phone, '2 120').reply!;
    expect(late).toMatch(/Окно перенесено|Свободных окон нет/);

    const status = s.inbound(phone, '?').reply!;
    expect(status).toContain('ТЖ-');

    // Ответы ушли одним SMS на каждую команду, входящие записаны в журнал.
    await flushPromises();
    expect(smsTo(h, phone)).toHaveLength(4);
    expect(smsRepo.list(h.db, { phone }).filter((r) => r.direction === 'in')).toHaveLength(4);
    expect(h.errors()).toEqual([]);
  });

  it('незнакомый номер без записи — подсказка; казахский текст — ответ на казахском', () => {
    h = createHarness();
    expect(h.services.smsCommands.inbound('+77015550078', '1').reply).toContain('Запишитесь');
    expect(h.services.smsCommands.inbound('+77015550079', 'көмек').reply).toContain('келемін');
  });
});

describe('КПП', () => {
  it('номер без записи: тревога, оператор отказывает; QR-пропуск записанной машины открывает шлагбаум', () => {
    h = createHarness();
    const s = h.services;
    const unknown = s.gate.handleRead({
      gateId: 'gate1',
      cameraId: 'cam_gate1',
      raw: '999ZZZ09',
      confidence: 0.93,
      source: 'camera',
      recognitionMs: 500,
    });
    expect(unknown.read).toMatchObject({ decision: 'manual', reason: 'no_booking' });
    expect(s.alerts.list('open').some((a) => a.type === 'unknown_plate' && a.plate === '999ZZZ09')).toBe(true);
    const denied = s.gate.confirm('gate1', unknown.read.id, null, 'deny', GATE);
    expect(denied.read.decision).toBe('deny');
    // Неизвестную машину оператор КПП впустить не может — её регистрирует диспетчер.
    expect(() => s.gate.confirm('gate1', unknown.read.id, null, 'open', GATE)).toThrowError(/dispatcher/);

    const walkIn = s.dispatch.create(
      {
        plate: '999ZZZ09',
        phone: '+77015550111',
        driverName: 'Без записи',
        materialId: 'limestone',
        supplierId: 'sup_north',
        waybillId: null,
        slotStart: null,
        channel: 'walk_in',
      },
      DISPATCHER,
    );
    expect(walkIn).toMatchObject({ status: 'at_gate', channel: 'walk_in', slotStart: null });
    expect(walkIn.weighbridgeId).not.toBeNull();
    expect(s.alerts.list('open').some((a) => a.type === 'unknown_plate')).toBe(false);

    const { demoCode } = s.auth.requestCode('+77015550222');
    const { driver } = s.auth.verifyCode({ phone: '+77015550222', code: demoCode! });
    s.driver.addVehicle(driver.id, { plate: '555KTX02', type: 'cement_tanker' });
    const booked = s.driver.book(
      driver.id,
      { plate: '555KTX02', materialId: 'cement_bulk', supplierId: 'cus_beton', waybillId: null, slotStart: h.at('08:00') },
      { kind: 'driver', driverId: driver.id },
    );
    // 07:40 — рано для окна 08:00 (въезд с 07:45): пропуск не обходит окно, нужен оператор.
    expect(s.gate.pass('gate1', booked.passCode).read.decision).toBe('confirm');
    h.clock.set(h.at('07:50'));
    const pass = s.gate.pass('gate1', booked.passCode.toLowerCase());
    expect(pass.read).toMatchObject({ decision: 'auto_open', plate: '555KTX02' });
    expect(pass.visit?.status).toBe('at_gate');
    expect(() => s.gate.pass('gate1', booked.passCode)).toThrowError(/already been used/);
  });
});

describe('вход и ограничения', () => {
  it('код по SMS: повтор не чаще раза в минуту, 5 попыток, неверный код', () => {
    h = createHarness();
    const auth = h.services.auth;
    const phone = '8 701 555 33 44';
    const first = auth.requestCode(phone);
    expect(first).toMatchObject({ sent: true, isNew: true });
    expect(() => auth.requestCode(phone)).toThrowError(/less than a minute/);
    h.real.advance(61_000);
    const second = auth.requestCode(phone);
    expect(second.demoCode).not.toBe(null);
    for (let i = 0; i < 5; i++) {
      expect(() => auth.verifyCode({ phone, code: '0000' === second.demoCode ? '1111' : '0000' })).toThrowError(/Wrong code/);
    }
    expect(() => auth.verifyCode({ phone, code: second.demoCode! })).toThrowError(/Too many attempts/);
    expect(() => auth.requestCode('12')).toThrowError(/Not a phone/);
  });

  it('токен водителя открывает только его роль; персонал — по роли', () => {
    h = createHarness();
    const auth = h.services.auth;
    const { demoCode } = auth.requestCode('+77015550333');
    const { token, driver } = auth.verifyCode({ phone: '+77015550333', code: demoCode!, lang: 'kk' });
    expect(driver.lang).toBe('kk');
    expect(auth.authenticate(token)).toEqual({ kind: 'driver', driverId: driver.id });
    expect(auth.authenticate(`${token}x`)).toBeNull();
    const staff = auth.staffLogin('gate', undefined);
    expect(auth.authenticate(staff.token)).toEqual({ kind: 'staff', userId: 'staff_gate', role: 'gate' });
  });
});

describe('склад, отчёт, демо', () => {
  it('расход по времени; отчёт смены с базовой линией; сброс демо очищает день', () => {
    h = createHarness();
    const s = h.services;
    const before = materialsRepo.getById(h.db, 'limestone')!.stockT;
    s.stock.tick(2 * HOUR);
    expect(materialsRepo.getById(h.db, 'limestone')!.stockT).toBeCloseTo(before - 100, 5);
    expect(materialsRepo.getById(h.db, 'cement_bulk')!.stockT).toBeGreaterThan(6000);
    expect(s.stock.forecasts()).toHaveLength(7);

    const yesterday = s.reports.shift('2026-11-28', 'day');
    expect(yesterday.kpi.completed).toBeGreaterThan(50);
    expect(yesterday.kpi.baselineGateWaitMin).toBe(95);
    expect(yesterday.hourly.every((p) => p.capacity === 12)).toBe(true);
    expect(s.reports.shiftCsv('2026-11-28', 'day').startsWith('\uFEFFРейс;Статус')).toBe(true);
    const snapshot = s.reports.snapshot();
    expect(snapshot.scales).toHaveLength(2);
    expect(snapshot.gates[0]?.barrier).toBe('closed');

    const { demoCode } = s.auth.requestCode('+77015550444');
    const { driver } = s.auth.verifyCode({ phone: '+77015550444', code: demoCode! });
    s.driver.addVehicle(driver.id, { plate: '347KTX02', type: 'dump_truck' });
    const v = s.driver.book(
      driver.id,
      { plate: '347KTX02', materialId: 'clay', supplierId: null, waybillId: null, slotStart: h.at('09:00') },
      { kind: 'driver', driverId: driver.id },
    );
    const resets: number[] = [];
    h.bus.subscribeClient((e) => {
      if (e.type === 'reset') resets.push(e.data.at);
    });
    h.clock.set(h.at('12:00'));
    // Сброс ведёт на сегодняшнее утро по настоящим часам завода — пусть они показывают день конкурса.
    h.real.advance(h.at('09:00') - h.real.now());
    s.demo.reset();
    expect(visitsRepo.getById(h.db, v.id)).toBeNull();
    expect(h.clock.now()).toBe(h.at('07:40'));
    expect(resets).toHaveLength(1);
    expect(materialsRepo.getById(h.db, 'limestone')!.stockT).toBe(2400);
  });
});
