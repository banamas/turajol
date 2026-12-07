/**
 * ИИ-планировщик через сервисы: перенос опаздывающего (F1 — другие не сдвигаются, F2 — честное
 * предупреждение), поломка (окно освобождено, приоритет сохранён), режим «предлагать» с утверждением
 * и отменой диспетчером, неявка, истечение вызова, напоминания.
 */
import { afterEach, describe, expect, it } from 'vitest';
import { MINUTE } from '@tz/shared';
import { driversRepo, notificationsRepo, vehiclesRepo, visitEventsRepo } from '../../src/db/repos';
import type { Actor } from '../../src/services';
import { createHarness, flushPromises, smsTo, type Harness } from './harness';

const DISPATCHER: Actor = { kind: 'staff', userId: 'staff_dispatcher', role: 'dispatcher' };

let h: Harness;
afterEach(() => h.close());

let phoneSeq = 0;
/** Водитель с машиной; номера машин разные, чтобы правило «одна запись на машину» не мешало. */
function driverWithTruck(plate: string): { driverId: string; actor: Actor; phone: string } {
  const phone = `+7701555${String(1000 + phoneSeq++).slice(-4)}`;
  const s = h.services;
  const { demoCode } = s.auth.requestCode(phone);
  const { driver } = s.auth.verifyCode({ phone, code: demoCode!, name: 'Водитель', lang: 'ru' });
  s.driver.addVehicle(driver.id, { plate, type: 'tipper_trailer' });
  return { driverId: driver.id, actor: { kind: 'driver', driverId: driver.id }, phone };
}

function bookAt(d: { driverId: string; actor: Actor }, plate: string, slot: string) {
  return h.services.driver.book(
    d.driverId,
    { plate, materialId: 'limestone', supplierId: 'sup_north', waybillId: null, slotStart: h.at(slot) },
    d.actor,
  );
}

describe('ИИ-планировщик', () => {
  it('«Опаздываю на час» за 80 минут: перенос только этой машины, приоритет сохранён (F1, F2)', async () => {
    h = createHarness({ aiMode: 'auto' });
    const late = driverWithTruck('123ABC09');
    const other = driverWithTruck('456DEF09');
    const lateVisit = bookAt(late, '123ABC09', '09:00');
    const otherVisit = bookAt(other, '456DEF09', '09:00');

    const { visit, decision } = h.services.driver.delay(lateVisit.id, 60, late.actor);

    expect(decision).toMatchObject({ kind: 'move_later', status: 'applied', reason: 'early_report', by: 'ai' });
    expect(visit.slotStart).toBe(h.at('10:00'));
    expect(visit.originalSlotStart).toBe(h.at('09:00'));
    expect(visit.earlyReport).toBe(true);
    expect(visit.priorityReasons).toContain('early_report');
    expect(visit.autoMoves).toBe(1);
    expect(h.services.visits.get(otherVisit.id).slotStart).toBe(h.at('09:00'));
    expect(smsTo(h, late.phone).some((t) => t.includes('10:00'))).toBe(true);
    await flushPromises();
    expect(h.errors()).toEqual([]);
  });

  it('опоздание в пределах льготы — окно остаётся, водителю подтверждение', () => {
    h = createHarness({ aiMode: 'auto' });
    const d = driverWithTruck('123ABC09');
    const v = bookAt(d, '123ABC09', '09:00');
    const { visit, decision } = h.services.driver.delay(v.id, 30, d.actor);
    expect(decision).toBeNull();
    expect(visit.slotStart).toBe(h.at('09:00'));
    const kinds = notificationsRepo.listByDriver(h.db, d.driverId).map((n) => n.kind);
    expect(kinds).toContain('delay_ack');
  });

  it('поломка: окно освобождено с причиной, приоритет сохранён; после ремонта — новое окно', () => {
    h = createHarness({ aiMode: 'auto' });
    const d = driverWithTruck('123ABC09');
    const v = bookAt(d, '123ABC09', '08:30');
    h.services.driver.depart(v.id, d.actor);

    const broken = h.services.driver.breakdown(v.id, d.actor);
    expect(broken.slotStart).toBeNull();
    expect(broken.priorityReasons).toContain('breakdown');
    expect(h.services.decisions.list({ visitId: v.id })[0]).toMatchObject({ kind: 'release', reason: 'breakdown', status: 'applied' });
    expect(h.services.alerts.list('open').some((a) => a.type === 'breakdown' && a.visitId === v.id)).toBe(true);

    h.advance(40 * MINUTE);
    const { visit, decision } = h.services.driver.resume(v.id, d.actor);
    expect(decision).toMatchObject({ kind: 'priority', reason: 'breakdown_resolved', status: 'applied' });
    expect(visit.slotStart).not.toBeNull();
    expect(visit.breakdownAt).toBeNull();
    expect(visit.priorityReasons).toContain('breakdown');
  });

  it('режим «предлагать»: диспетчер утверждает перенос, затем отменяет его в один клик', () => {
    h = createHarness({ aiMode: 'suggest' });
    const d = driverWithTruck('123ABC09');
    const v = bookAt(d, '123ABC09', '09:00');
    const { visit, decision } = h.services.driver.delay(v.id, 120, d.actor);
    expect(decision?.status).toBe('suggested');
    expect(visit.slotStart).toBe(h.at('09:00'));
    // Повторный прогон не плодит такое же предложение.
    h.services.planner.runOnce();
    expect(h.services.decisions.list({ visitId: v.id }).filter((x) => x.status === 'suggested')).toHaveLength(1);

    const applied = h.services.planner.applyDecision(decision!.id, DISPATCHER);
    expect(applied).toMatchObject({ status: 'applied', by: 'staff_dispatcher' });
    const moved = h.services.visits.get(v.id);
    expect(moved.slotStart).toBe(decision!.toSlotStart);
    expect(moved.autoMoves).toBe(0);

    const reverted = h.services.planner.revertDecision(decision!.id, DISPATCHER);
    expect(reverted.status).toBe('reverted');
    expect(h.services.visits.get(v.id).slotStart).toBe(h.at('09:00'));
  });

  it('неявка: окно и льгота прошли, машина молчит — no_show и мягкий учёт водителю', () => {
    h = createHarness({ aiMode: 'auto' });
    const visit = h.services.dispatch.create(
      {
        plate: '789GHK09',
        phone: '+77015557777',
        driverName: 'По звонку',
        materialId: 'coal',
        supplierId: 'sup_coal',
        waybillId: null,
        slotStart: h.at('08:00'),
        channel: 'call',
      },
      DISPATCHER,
    );
    expect(visit.channel).toBe('call');
    expect(vehiclesRepo.get(h.db, '789GHK09')?.type).toBe('tipper_trailer');

    h.clock.set(h.at('08:46'));
    h.services.planner.runOnce();
    const row = h.services.visits.get(visit.id);
    expect(row.status).toBe('no_show');
    expect(driversRepo.getById(h.db, visit.driverId)!.noShows30d).toBe(1);
    expect(h.services.alerts.list('open').some((a) => a.type === 'no_show')).toBe(true);
  });

  it('вызов истёк: машина снова ждёт на стоянке, диспетчер видит тревогу', () => {
    h = createHarness({ aiMode: 'auto' });
    const d = driverWithTruck('123ABC09');
    const v = bookAt(d, '123ABC09', '08:00');
    h.services.demo.arrive(v.id);
    h.services.planner.call(v.id, DISPATCHER);
    expect(h.services.visits.get(v.id).status).toBe('called');

    h.advance(16 * MINUTE);
    h.services.planner.runOnce();
    const after = h.services.visits.get(v.id);
    // Истёкший вызов вернул машину на стоянку; если весы свободны, ИИ вызывает её снова.
    expect(['arrived', 'called']).toContain(after.status);
    expect(h.services.alerts.list('open').some((a) => a.type === 'call_expired' && a.visitId === v.id)).toBe(true);
    expect(visitEventsRepo.listByVisit(h.db, v.id).some((e) => e.data.to === 'arrived' && e.actor === 'system')).toBe(true);
  });

  it('напоминания: за 2 ч — «подтвердите», ответ «Еду» сохраняет место; не больше одного за проход', () => {
    h = createHarness({ aiMode: 'auto' });
    const d = driverWithTruck('123ABC09');
    const v = bookAt(d, '123ABC09', '11:00');
    h.clock.set(h.at('09:05'));
    h.services.reminders.run(h.clock.now());
    h.services.reminders.run(h.clock.now());
    const kinds = notificationsRepo.listByDriver(h.db, d.driverId).map((n) => n.kind);
    expect(kinds.filter((k) => k === 'confirm_request')).toHaveLength(1);
    expect(h.services.driver.confirm(v.id, d.actor).times.confirmedAt).toBe(h.clock.now());
  });

  it('водитель сам выбирает другое окно; чужой визит для водителя не существует', () => {
    h = createHarness({ aiMode: 'auto' });
    const d = driverWithTruck('123ABC09');
    const stranger = driverWithTruck('456DEF09');
    const v = bookAt(d, '123ABC09', '09:00');
    expect(h.services.driver.reschedule(v.id, h.at('11:30'), d.actor).slotStart).toBe(h.at('11:30'));
    expect(() => h.services.driver.cancel(v.id, null, stranger.actor)).toThrowError(/not found/);
    const cancelled = h.services.driver.cancel(v.id, 'передумал', d.actor);
    expect(cancelled.status).toBe('cancelled');
    expect(driversRepo.getById(h.db, d.driverId)!.noShows30d).toBe(0);
  });
});
