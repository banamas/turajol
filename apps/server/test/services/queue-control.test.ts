/**
 * Управление очередью диспетчером: ручной порядок (первой / выше / ниже / вернуть ИИ), сброс,
 * пауза автовызова, отзыв вызова. ИИ уважает решения диспетчера: вызывает закреплённых первыми,
 * на паузе молчит, отозванную машину сразу обратно не зовёт.
 */
import { afterEach, describe, expect, it } from 'vitest';
import { notificationsRepo } from '../../src/db/repos';
import { applyQueueMove } from '../../src/services/manual-queue';
import type { Actor } from '../../src/services';
import { createHarness, type Harness } from './harness';

const DISPATCHER: Actor = { kind: 'staff', userId: 'staff_dispatcher', role: 'dispatcher' };

describe('applyQueueMove', () => {
  const order = ['a', 'b', 'c', 'd'];
  const none = new Set<string>();

  it('«первой» закрепляет только саму машину, уже закреплённые остаются за ней', () => {
    expect(applyQueueMove(order, none, 'c', 'top')).toEqual(['c']);
    expect(applyQueueMove(['a', 'b', 'c', 'd'], new Set(['a']), 'd', 'top')).toEqual(['d', 'a']);
  });

  it('«выше»/«ниже» закрепляют всё до нового места, чтобы показанный порядок не уплыл', () => {
    expect(applyQueueMove(order, none, 'c', 'up')).toEqual(['a', 'c']);
    expect(applyQueueMove(order, none, 'a', 'down')).toEqual(['b', 'a']);
  });

  it('двигать некуда — null; «первой» для первой по ИИ закрепляет её', () => {
    expect(applyQueueMove(order, none, 'a', 'up')).toBeNull();
    expect(applyQueueMove(order, none, 'd', 'down')).toBeNull();
    expect(applyQueueMove(order, none, 'a', 'top')).toEqual(['a']);
    expect(applyQueueMove(order, new Set(['a']), 'a', 'top')).toBeNull();
  });

  it('«вернуть ИИ» снимает закрепление только с этой машины', () => {
    expect(applyQueueMove(['a', 'b', 'c'], new Set(['a', 'b']), 'a', 'auto')).toEqual(['b']);
    expect(applyQueueMove(order, none, 'a', 'auto')).toBeNull();
  });
});

describe('очередь под управлением диспетчера', () => {
  let h: Harness | undefined;
  afterEach(() => {
    h?.close();
    h = undefined;
  });

  let phoneSeq = 0;
  function arrivedTruck(harness: Harness, plate: string, slot: string): string {
    const phone = `+7701888${String(1000 + phoneSeq++).slice(-4)}`;
    const { demoCode } = harness.services.auth.requestCode(phone);
    const { driver } = harness.services.auth.verifyCode({ phone, code: demoCode!, name: 'Водитель', lang: 'ru' });
    harness.services.driver.addVehicle(driver.id, { plate, type: 'tipper_trailer' });
    const visit = harness.services.driver.book(
      driver.id,
      { plate, materialId: 'clay', supplierId: 'sup_clay2', waybillId: null, slotStart: harness.at(slot) },
      { kind: 'driver', driverId: driver.id },
    );
    harness.services.demo.arrive(visit.id);
    return visit.id;
  }

  function setup() {
    const harness = createHarness({ aiMode: 'auto' });
    h = harness;
    harness.services.settings.patch({ callsPaused: true });
    harness.clock.set(harness.at('08:45'));
    const a = arrivedTruck(harness, '301QAA09', '09:00');
    const b = arrivedTruck(harness, '302QBB09', '09:30');
    const c = arrivedTruck(harness, '303QCC09', '10:00');
    const position = (id: string) => harness.services.dispatch.detail(id).visit.queuePosition;
    const status = (id: string) => harness.services.visits.get(id).status;
    return { harness, a, b, c, position, status };
  }

  it('пауза автовызова: ИИ никого не вызывает, даже когда весы свободны', () => {
    const { harness, a, b, c, status } = setup();
    harness.services.planner.runOnce();
    expect([status(a), status(b), status(c)]).toEqual(['arrived', 'arrived', 'arrived']);
  });

  it('«первой» ставит машину в начало, ИИ вызывает её первой после снятия паузы', () => {
    const { harness, a, b, c, position, status } = setup();
    expect([position(a), position(b), position(c)]).toEqual([1, 2, 3]);

    const moved = harness.services.dispatch.queueMove(c, 'top', DISPATCHER);
    expect(moved).toMatchObject({ queuePosition: 1, queuePinned: true });
    expect([position(a), position(b)]).toEqual([2, 3]);
    expect(harness.services.dispatch.detail(c).events.some((e) => e.type === 'queue_move')).toBe(true);

    harness.services.settings.patch({ callsPaused: false });
    harness.services.planner.runOnce();
    // Окно C ещё не наступило — без диспетчера ИИ её не позвал бы; B (09:30) так и ждёт.
    expect(status(c)).toBe('called');
    expect(status(b)).toBe('arrived');
  });

  it('«ниже» и сброс ручного порядка', () => {
    const { harness, a, b, c, position } = setup();
    harness.services.dispatch.queueMove(a, 'down', DISPATCHER);
    expect([position(b), position(a), position(c)]).toEqual([1, 2, 3]);

    const { unpinned } = harness.services.dispatch.queueReset(DISPATCHER);
    expect(unpinned).toBe(2);
    expect([position(a), position(b), position(c)]).toEqual([1, 2, 3]);
    expect(harness.services.dispatch.detail(a).visit.queuePinned).toBe(false);
  });

  it('двигать можно только ждущую на стоянке машину', () => {
    const { harness, a } = setup();
    harness.services.dispatch.call(a, DISPATCHER);
    expect(() => harness.services.dispatch.queueMove(a, 'top', DISPATCHER)).toThrow();
  });

  it('отзыв вызова: машина снова на стоянке, водитель предупреждён, ИИ сразу её не зовёт', () => {
    const { harness, a, status } = setup();
    harness.services.settings.patch({ callsPaused: false });
    harness.services.planner.runOnce();
    expect(status(a)).toBe('called');

    const back = harness.services.dispatch.recall(a, DISPATCHER);
    expect(back.status).toBe('arrived');
    const driverId = harness.services.visits.get(a).driverId;
    expect(notificationsRepo.listByDriver(harness.db, driverId).map((n) => n.kind)).toContain('call_cancelled');

    harness.services.planner.runOnce();
    expect(status(a)).toBe('arrived');
    expect(() => harness.services.dispatch.recall(a, DISPATCHER)).toThrow();
  });
});
