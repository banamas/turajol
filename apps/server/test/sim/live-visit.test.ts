/**
 * Живая машина жюри на демо-заводе — тот же путь, что на показе: телефон записывается на сегодня,
 * жмёт «Выехал», виртуальный GPS довозит машину до стоянки, ИИ вызывает её на КПП, водитель свайпает
 * «Еду на КПП» — и дальше площадка ведёт её сама, как любую машину дня: камера → шлагбаум → весы →
 * разгрузка → весы → выезд. Никаких рук охраны и вебкамеры.
 *
 * Водитель, не ответивший на вызов, стоит на своём месте: вызов истекает, диспетчер видит тревогу,
 * ИИ вызывает снова — ответил на второй вызов, поехал.
 *
 * Всё идёт по виртуальным часам (FixedClock, шаг 15 с), поэтому время рейса проверяется числом.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { PlateReadDTO, VisitStatus } from '@tz/shared';
import { MINUTE, localDateKey } from '@tz/shared';
import { GATE_CAMERA_ID } from '../../src/db/seed/world';
import type { Actor } from '../../src/services';
import { uniformSchedule, warmUpSchedule } from '../../src/sim';
import { UTC_OFFSET_MIN } from '../db/helpers';
import { createSimStand, runDay, type SimStand } from './helpers';

// Один и тот же день при каждом прогоне: случайность мира засевается от id визитов (см. deterministic-ids).
vi.mock('../../src/core/ids', async (importOriginal) =>
  (await import('./deterministic-ids')).seededIds(await importOriginal<typeof import('../../src/core/ids')>()),
);

/** Шаг часов как у живого демо на ×60 (тик 250 мс реального времени = 15 с модели). */
const LIVE_STEP = uniformSchedule(15_000);
/** От «Еду на КПП» до выезда с квитанцией — не дольше этого (разгрузка глины 8–12 мин, два взвешивания). */
const ACK_TO_COMPLETED_MAX_MS = 75 * MINUTE;
/** Глиняный карьер — 13 мин дороги и 2 мин ожидания настоящего GPS после «Выехал». */
const DRIVE_MAX_MS = 40 * MINUTE;

interface LiveDriver {
  readonly driverId: string;
  readonly actor: Actor;
  readonly plate: string;
}

describe('live jury truck on the demo plant', () => {
  let stand: SimStand;
  const statuses = new Map<string, VisitStatus[]>();
  const reads: PlateReadDTO[] = [];

  const now = () => stand.day.clock.now();
  const services = () => stand.day.services;
  const visit = (id: string) => services().visits.get(id);
  const phase = (id: string) => stand.day.engine.floor.phaseOf(id);

  /** Шагать мир, пока не выполнится условие; вернуть, сколько виртуального времени прошло. */
  async function runUntil(done: () => boolean, maxMs: number): Promise<number> {
    const startedAt = now();
    while (!done() && now() - startedAt < maxMs) {
      await runDay(stand, Math.min(startedAt + maxMs, now() + MINUTE), LIVE_STEP);
    }
    return now() - startedAt;
  }

  function registerLiveDriver(phone: string, plate: string): LiveDriver {
    const s = services();
    const { demoCode } = s.auth.requestCode(phone);
    const { driver } = s.auth.verifyCode({ phone, code: demoCode!, name: 'Член жюри', lang: 'ru' });
    s.driver.addVehicle(driver.id, { plate, type: 'dump_truck' });
    return { driverId: driver.id, actor: { kind: 'driver', driverId: driver.id }, plate };
  }

  /** Запись на сегодня — первое окно, где есть место (как жюри с телефона: глина, Глиняный карьер №2). */
  function bookToday(driver: LiveDriver): string {
    const s = services();
    const date = localDateKey(now(), UTC_OFFSET_MIN);
    const { slots } = s.booking.slots({ date, materialId: 'clay', supplierId: 'sup_clay2' }, driver.driverId);
    const open = slots.filter((slot) => slot.capacity > slot.booked).sort((a, b) => a.start - b.start);
    for (const slot of open) {
      try {
        const visit = s.driver.book(
          driver.driverId,
          { plate: driver.plate, materialId: 'clay', supplierId: 'sup_clay2', waybillId: null, slotStart: slot.start },
          driver.actor,
        );
        return visit.id;
      } catch {
        // Окно заняли машины дня между запросом и записью — следующее.
      }
    }
    throw new Error('no free window today');
  }

  /** Прогноз в пути, раз в виртуальную минуту: сколько осталось и «Приедете …». */
  const drives = new Map<string, { at: number; distanceKm: number | null; etaAt: number | null }[]>();

  /** Запись → «Выехал» → виртуальный GPS до стоянки → вызов ИИ. */
  async function driveToCall(driver: LiveDriver): Promise<string> {
    const visitId = bookToday(driver);
    expect(services().driver.depart(visitId, driver.actor).status).toBe('en_route');
    const samples: { at: number; distanceKm: number | null; etaAt: number | null }[] = [];
    drives.set(visitId, samples);
    await runUntil(() => {
      const v = visit(visitId);
      if (v.status === 'en_route' && v.etaSource === 'gps') {
        samples.push({ at: now(), distanceKm: v.etaDistanceKm, etaAt: v.etaAt });
      }
      return v.status === 'arrived';
    }, DRIVE_MAX_MS);
    expect(visit(visitId).status).toBe('arrived');
    // Стоит на своём машино-месте — на площадке, не «в поле».
    expect(phase(visitId)).toBe('parked');
    expect(services().visits.dto(visitId).parkingStall).not.toBeNull();
    const slotStart = visit(visitId).slotStart!;
    await runUntil(() => visit(visitId).status === 'called', Math.max(slotStart - now(), 0) + 60 * MINUTE);
    expect(visit(visitId).status).toBe('called');
    return visitId;
  }

  /** «Еду на КПП» → рейс закрыт с квитанцией за ограниченное виртуальное время. */
  async function ackAndFinish(driver: LiveDriver, visitId: string): Promise<number> {
    expect(phase(visitId)).toBe('parked');
    services().driver.ackCall(visitId, driver.actor);
    const took = await runUntil(() => visit(visitId).status === 'completed', ACK_TO_COMPLETED_MAX_MS);
    expect(visit(visitId).status).toBe('completed');
    expect(took).toBeLessThanOrEqual(ACK_TO_COMPLETED_MAX_MS);
    return took;
  }

  beforeAll(async () => {
    stand = createSimStand();
    await runDay(stand, stand.at('08:30'), warmUpSchedule(stand.plan));
    stand.day.bus.on('visit.changed', (e) => {
      const seen = statuses.get(e.visitId) ?? [];
      if (seen[seen.length - 1] !== e.status) seen.push(e.status);
      statuses.set(e.visitId, seen);
    });
    stand.day.bus.subscribeClient((event) => {
      if (event.type === 'plate_read') reads.push(event.data);
    });
  }, 120_000);

  afterAll(() => stand.close());

  it('book → depart → arrive → called → ack → camera → weigh-in → unload → weigh-out → completed', async () => {
    const driver = registerLiveDriver('+77015550101', '512JRY02');
    const visitId = await driveToCall(driver);

    // В пути машина жюри не стоит посреди трассы (километры тают каждую минуту), а «Приедете …»,
    // как только измерена скорость (со второго пинга; без данных о пробках первый прогноз — по
    // профилю маршрута), не скачет вверх.
    const samples = drives.get(visitId)!;
    expect(samples.length).toBeGreaterThanOrEqual(5);
    for (let i = 1; i < samples.length; i++) {
      const [prev, cur] = [samples[i - 1]!, samples[i]!];
      expect(cur.distanceKm!).toBeLessThan(prev.distanceKm!);
      if (i >= 2) expect(cur.etaAt! - prev.etaAt!).toBeLessThanOrEqual(MINUTE);
    }

    // Вызван, но водитель ещё не ответил — машина стоит на месте.
    await runUntil(() => false, 2 * MINUTE);
    expect(visit(visitId).status).toBe('called');
    expect(phase(visitId)).toBe('parked');

    await ackAndFinish(driver, visitId);
    expect(statuses.get(visitId)).toEqual(
      expect.arrayContaining(['arrived', 'called', 'at_gate', 'weigh_in', 'processing', 'weigh_out', 'completed']),
    );
    const order = statuses.get(visitId)!;
    const onSite = order.filter((s) => ['at_gate', 'weigh_in', 'processing', 'weigh_out', 'completed'].includes(s));
    expect(onSite).toEqual(['at_gate', 'weigh_in', 'processing', 'weigh_out', 'completed']);

    // На КПП номер прочитала камера и открыла шлагбаум сама — не охрана руками.
    const read = reads.find((r) => r.matchedVisitId === visitId);
    expect(read).toMatchObject({ plate: '512JRY02', decision: 'auto_open', cameraId: GATE_CAMERA_ID });
    expect(read?.snapshot).not.toBeNull();

    // Квитанция: два взвешивания и нетто; накладной у рейса нет — веса «по накладной» не придумываем.
    const receipt = services().visits.dto(visitId);
    expect(receipt.weights.firstKg).toBeGreaterThan(0);
    expect(receipt.weights.secondKg).toBeGreaterThan(0);
    expect(receipt.weights.netKg).toBeGreaterThan(0);
    expect(receipt.declaredNetKg).toBeNull();
    expect(receipt.times.gateOutAt).not.toBeNull();
    expect(phase(visitId)).toBeNull();
  }, 120_000);

  it('a live driver who ignores the call stays parked; the call expires and the AI calls again', async () => {
    const driver = registerLiveDriver('+77015550102', '613JRZ02');
    const visitId = await driveToCall(driver);
    const firstCall = visit(visitId).calledAt!;

    await runUntil(() => visit(visitId).status !== 'called', 30 * MINUTE);
    expect(visit(visitId).status).toBe('arrived');
    expect(phase(visitId)).toBe('parked');
    expect(
      services()
        .alerts.listForVisit(visitId)
        .some((a) => a.type === 'call_expired'),
    ).toBe(true);
    // Ответ на истёкший вызов не принимается — водитель ждёт нового.
    expect(() => services().driver.ackCall(visitId, driver.actor)).toThrow();

    await runUntil(() => visit(visitId).status === 'called', 60 * MINUTE);
    expect(visit(visitId)).toMatchObject({ status: 'called', callCount: 2 });
    expect(visit(visitId).calledAt).toBeGreaterThan(firstCall);

    await ackAndFinish(driver, visitId);
  }, 120_000);

  it('plays the live trips without invalid transitions or errors', () => {
    expect(stand.day.engine.stats.errorsOf('invalid_transition')).toBe(0);
    expect(stand.day.engine.stats.unexpectedErrors).toBe(0);
    expect(stand.log.errors()).toEqual([]);
  });
});
