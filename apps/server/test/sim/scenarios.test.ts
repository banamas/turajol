/**
 * Сценарии демо-пульта на прогретом утре: каждый возвращает машину, на которой разыгран, а ИИ,
 * КПП и весовая реагируют сами — тревоги, решения и статусы видны через сервисы, как на экранах.
 * Заодно проверяем, что шаг движка остаётся лёгким (тик живого демо — 250 мс реального времени).
 */
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { AlertType } from '@tz/shared';
import { MINUTE } from '@tz/shared';
import { plateReadsRepo } from '../../src/db/repos';
import type { Actor } from '../../src/services';
import { runScenario, uniformSchedule, warmUpSchedule } from '../../src/sim';
import { createSimStand, runDay, type SimStand } from './helpers';

// Один и тот же день при каждом прогоне: случайность мира засевается от id визитов (см. deterministic-ids).
vi.mock('../../src/core/ids', async (importOriginal) =>
  (await import('./deterministic-ids')).seededIds(await importOriginal<typeof import('../../src/core/ids')>()),
);

const LIVE_STEP = uniformSchedule(30_000);
/** Шаг 5 с — когда важны секунды (неисправность длится 30 с реального времени). */
const FINE_STEP = uniformSchedule(5_000);
const GUARD: Actor = { kind: 'staff', userId: 'staff_gate', role: 'gate' };

describe('demo scenarios', () => {
  let stand: SimStand;
  /** Машина сценария «приписка веса»: её разовую крупную приписку поймали отдельно — не часть CUSUM-сюжета. */
  let inflatedVisitId: string | null = null;

  const now = () => stand.day.clock.now();
  const services = () => stand.day.services;
  const runFor = (minutes: number) => runDay(stand, now() + minutes * MINUTE, LIVE_STEP);
  const run = (name: Parameters<typeof runScenario>[1]) => runScenario(stand.day.engine, name, now());
  const openAlerts = (type: AlertType) =>
    services()
      .alerts.list('open')
      .filter((a) => a.type === type);
  const visit = (id: string) => services().visits.find(id)!;

  beforeAll(async () => {
    stand = createSimStand();
    await runDay(stand, stand.at('08:00'), warmUpSchedule(stand.plan));
  }, 120_000);

  afterAll(() => stand.close());

  it('keeps the engine step light during a busy hour', async () => {
    const engine = stand.day.engine;
    const step = engine.step.bind(engine);
    const times: number[] = [];
    // Процессорное время шага, а не время по часам: соседние воркеры полного прогона делят ядра,
    // и «по часам» шаг растягивается без всякой лишней работы движка.
    engine.step = (at: number) => {
      const started = process.cpuUsage();
      step(at);
      const used = process.cpuUsage(started);
      times.push((used.user + used.system) / 1000);
    };
    try {
      await runFor(60);
    } finally {
      engine.step = step;
    }
    const mean = times.reduce((s, t) => s + t, 0) / times.length;
    // Тик реального времени — 250 мс; шаг в среднем до 60 мс оставляет запас (на чистом прогоне — около 30 мс).
    expect(mean).toBeLessThan(60);
  }, 60_000);

  it('breakdown: a truck on the road stops, the AI frees its window and keeps its priority', async () => {
    const result = run('breakdown');
    expect(result.ok).toBe(true);
    const visitId = result.visitId!;
    expect(visit(visitId).breakdownAt).not.toBeNull();
    expect(openAlerts('breakdown').some((a) => a.visitId === visitId)).toBe(true);
    await runFor(2);
    const decisions = services().decisions.list({ visitId });
    expect(decisions.some((d) => d.kind === 'release' && d.reason === 'breakdown')).toBe(true);
  }, 60_000);

  it('late_silent: the AI notices the late truck by GPS and moves its window', async () => {
    const result = run('late_silent');
    expect(result.ok).toBe(true);
    const visitId = result.visitId!;
    for (let i = 0; i < 12; i++) {
      if (
        services()
          .decisions.list({ visitId })
          .some((d) => d.kind === 'move_later')
      )
        break;
      await runFor(5);
    }
    const decision = services()
      .decisions.list({ visitId })
      .find((d) => d.kind === 'move_later');
    expect(decision?.reason).toBe('late_predicted');
  }, 90_000);

  it('inflated_weight: +4 % on the waybill is caught at the second weighing and the truck is held', async () => {
    const result = run('inflated_weight');
    expect(result.ok).toBe(true);
    const visitId = result.visitId!;
    inflatedVisitId = visitId;
    for (let i = 0; i < 24 && visit(visitId).weigh2At === null; i++) await runFor(5);
    const held = visit(visitId);
    expect(held.verdict).toBe('critical');
    expect(held.status).toBe('hold');
    expect(
      services()
        .alerts.listForVisit(visitId)
        .some((a) => a.type === 'weight_discrepancy'),
    ).toBe(true);
  }, 120_000);

  it('supplier_bias: CUSUM raises the alarm for sup_north', async () => {
    const startedAt = now();
    const result = run('supplier_bias');
    expect(result.ok).toBe(true);
    for (let i = 0; i < 24 && !openAlerts('supplier_bias').length; i++) await runFor(5);
    expect(openAlerts('supplier_bias').some((a) => a.supplierId === 'sup_north')).toBe(true);
    // Каждая поставка по отдельности проходит проверку — приписку видит только CUSUM. Тревога по машине
    // прошлого сценария («приписка веса» могла достаться «Северному») поднята ещё до запуска этого.
    const northDiscrepancies = services()
      .alerts.list('open')
      .filter(
        (a) =>
          a.type === 'weight_discrepancy' &&
          a.supplierId === 'sup_north' &&
          a.at > startedAt &&
          a.visitId !== inflatedVisitId,
      );
    expect(northDiscrepancies).toEqual([]);
  }, 120_000);

  it('unknown_plate: the camera reads a plate without a booking, the guard admits it as a walk-in', async () => {
    const result = run('unknown_plate');
    expect(result.ok).toBe(true);
    await runFor(2);
    expect(openAlerts('unknown_plate').some((a) => a.plate === result.plate)).toBe(true);
    await runFor(30);
    const walkIn = services()
      .dispatch.list({ date: stand.plan.dateKey })
      .find((v) => v.plate === result.plate && v.channel === 'walk_in');
    expect(walkIn).toBeDefined();
  }, 60_000);

  it('low_confidence: a dirty plate needs one tap of the guard', async () => {
    const result = run('low_confidence');
    expect(result.ok).toBe(true);
    const visitId = result.visitId!;
    const dirtyRead = () =>
      services()
        .gate.overview('gate1')
        .recentReads.find((r) => r.matchedVisitId === visitId && r.decision === 'confirm');
    for (let i = 0; i < 24 && !dirtyRead(); i++) await runFor(5);
    expect(dirtyRead()?.confidence).toBeLessThan(0.85);
    // Охрана видит проблему с номером, а не «рано приехал».
    expect(dirtyRead()?.reason).not.toBe('too_early');
    await runFor(10);
    expect(['booked', 'en_route', 'arrived', 'called']).not.toContain(visit(visitId).status);
  }, 120_000);

  it('stock_crisis: limestone runs low and the planner prioritises limestone trucks', () => {
    const result = run('stock_crisis');
    expect(result.ok).toBe(true);
    expect(openAlerts('stock_low').some((a) => a.materialId === 'limestone')).toBe(true);
    const decisions = services().decisions.list({ since: now() - MINUTE, limit: 200 });
    expect(decisions.some((d) => d.kind === 'priority' && d.reason === 'material_urgent')).toBe(true);
  });

  it('morning_rush: 8–10 trucks without booking come at once and are served in the gaps', async () => {
    const before = services()
      .dispatch.list({ date: stand.plan.dateKey })
      .filter((v) => v.channel === 'walk_in').length;
    const result = run('morning_rush');
    expect(result.ok).toBe(true);
    await runFor(180);
    const walkIns = services()
      .dispatch.list({ date: stand.plan.dateKey })
      .filter((v) => v.channel === 'walk_in').length;
    expect(walkIns - before).toBeGreaterThanOrEqual(6);
  }, 120_000);

  it('axle_off_platform: a wheel on the scale edge holds the weight, alerts the operator and tells the driver; then it clears', async () => {
    const result = run('axle_off_platform');
    expect(result.ok).toBe(true);
    // Машина, которой «достанется» колесо на краю, известна сразу — её подсвечивают на экране.
    expect(result.visitId).not.toBeNull();
    const visitId = result.visitId!;
    const beamAlert = () => services().alerts.listForVisit(visitId).find((a) => a.type === 'platform_beam');
    // Если у весов никого, «первой заедет» машина с разгрузки — до часа модели (мешки — до 45 мин).
    for (let i = 0; i < 120 && !beamAlert(); i++) await runFor(0.5);
    expect(beamAlert()).toMatchObject({ status: 'open', severity: 'warning', params: { beam: 'entry' } });
    const before = visit(visitId);
    const driverId = visit(visitId).driverId;
    expect(
      services()
        .notifications.list(driverId)
        .filter((n) => n.kind === 'platform_beam' && n.visitId === visitId),
    ).toHaveLength(1);
    // 45 с реального времени (в тесте часы ×1) — водитель проехал вперёд, вес записан, тревога закрыта.
    await runFor(1.5);
    expect(beamAlert()?.status).toBe('resolved');
    const after = visit(visitId);
    expect(after.weigh1At !== before.weigh1At || after.weigh2At !== before.weigh2At).toBe(true);
  }, 60_000);

  it('scale_link_lost: weighbridge 1 goes offline, its queue moves to 2, then the link comes back', async () => {
    const result = run('scale_link_lost');
    expect(result.ok).toBe(true);
    expect(services().weighing.state('wb1')).toMatchObject({ online: false, captureBlock: 'offline' });
    const offline = openAlerts('scale_offline');
    expect(offline).toHaveLength(1);
    expect(offline[0]!.params).toMatchObject({ scaleId: 'wb1', toScaleId: 'wb2' });
    // Пока весы №1 без связи, новых машин на них не назначают.
    await runFor(0.5);
    const onWb1 = services()
      .dispatch.list({ date: stand.plan.dateKey })
      .filter((v) => v.weighbridgeId === 'wb1' && v.status === 'at_gate');
    expect(onWb1.length).toBeLessThanOrEqual(1);
    await runFor(1);
    expect(services().weighing.state('wb1').online).toBe(true);
    expect(openAlerts('scale_offline')).toEqual([]);
  }, 60_000);

  it('gate_obstacle: appears only under a raised boom, keeps the IR beam blocked ~30 s, then clears', async () => {
    const sensors = () => services().gate.state('gate1').sensors;
    const cancelled = () => stand.log.records.filter((r) => /gate obstacle cancelled/.test(r.msg ?? '')).length;
    let cancels = cancelled();
    expect(run('gate_obstacle').ok).toBe(true);
    // Препятствие ждёт, пока стрелу поднимут для очередной машины (сразу или позже, до 3 мин). Под
    // закрытой стрелой его не бывает ни на одном шаге: на экране нет «закрыт» рядом с «стрела не опустится».
    // Машин к КПП 3 мин не было — сценарий снят (запись в журнале), ведущий жмёт ещё раз.
    for (let i = 0; i < 240 && !sensors().irBeamBlocked; i++) {
      await runDay(stand, now() + 5_000, FINE_STEP);
      expect(sensors().irBeamBlocked && services().gate.state('gate1').barrier === 'closed').toBe(false);
      if (cancelled() > cancels) {
        cancels = cancelled();
        expect(sensors().irBeamBlocked).toBe(false);
        expect(run('gate_obstacle').ok).toBe(true);
      }
    }
    // Заметили в пределах шага 5 с после появления: ещё 20 с — оно на месте. Водителю красный.
    expect(services().gate.state('gate1').barrier).not.toBe('closed');
    expect(sensors()).toMatchObject({ irBeamBlocked: true, loopOccupied: false, trafficLight: 'red' });
    await runDay(stand, now() + 20_000, FINE_STEP);
    expect(sensors().irBeamBlocked).toBe(true);
    expect(services().gate.state('gate1').barrier).not.toBe('closed');
    await runFor(1);
    expect(sensors().irBeamBlocked).toBe(false);
    // Препятствие убрали — стрела не застряла открытой: опускается, как только проедет машина,
    // которую могли пропустить в эту минуту (проезд — 10–20 с).
    for (let i = 0; i < 8 && services().gate.state('gate1').barrier !== 'closed'; i++) await runFor(0.25);
    expect(services().gate.state('gate1').barrier).toBe('closed');
  }, 60_000);

  it('unknown_plate + guard denies: the truck turns around; the simulated guard never lets it in later', async () => {
    const result = run('unknown_plate');
    expect(result.ok).toBe(true);
    const plate = result.plate!;
    const readOf = () =>
      services()
        .gate.overview('gate1')
        .recentReads.find((r) => r.plate === plate);
    for (let i = 0; i < 20 && !readOf(); i++) await runFor(0.5);
    const read = readOf()!;
    expect(read.decision).toBe('manual');
    const visitsOf = () =>
      services()
        .dispatch.list({ date: stand.plan.dateKey })
        .filter((v) => v.plate === plate).length;
    const before = visitsOf();

    services().gate.confirm('gate1', read.id, null, 'deny', GUARD);
    // Терпение «живой охраны» в сценарии — 6 мин; ждём заметно дольше.
    await runFor(10);
    expect(visitsOf()).toBe(before);
    expect(plateReadsRepo.getById(stand.db, read.id)).toMatchObject({ decision: 'deny', reason: 'denied' });
    expect(stand.day.engine.floor.hasPlate(plate)).toBe(false);
  }, 60_000);

  it('repeated triggers pick another truck', () => {
    const first = run('breakdown');
    const second = run('breakdown');
    if (first.ok && second.ok) expect(second.visitId).not.toBe(first.visitId);
  });

  it('plays every scenario without invalid transitions or errors', () => {
    expect(stand.day.engine.stats.errorsOf('invalid_transition')).toBe(0);
    expect(stand.day.engine.stats.unexpectedErrors).toBe(0);
    expect(stand.log.errors()).toEqual([]);
  });
});
