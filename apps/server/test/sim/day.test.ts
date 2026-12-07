/**
 * Сутки демо-мира целиком через настоящие сервисы: прогрев утра как на живом сервере, передача
 * состояния новому экземпляру сервисов в 07:40, затем день шагами FixedClock по минуте.
 * Проверяем то, что обещаем жюри: машины доезжают и уходят, по записи ≥ 75 %, ожидание < 30 мин,
 * ИИ переносит опаздывающих, CUSUM ловит «Северный», живая запись с телефона всегда находит места
 * (≥ 2 в каждом окне от «сейчас + 30 мин» и завтра) — и ни одного недопустимого перехода и ошибки.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { VisitDTO } from '@tz/shared';
import { DAY, MINUTE, isOnSiteStatus, localDateKey } from '@tz/shared';
import { uniformSchedule, warmUpSchedule, type EngineState } from '../../src/sim';
import { UTC_OFFSET_MIN } from '../db/helpers';
import { createSimStand, runDay, type SimStand } from './helpers';

/** Живая запись с телефона жюри: окна от «сейчас + 30 мин» до конца дня и всё завтра — с ≥ 2 местами. */
const LIVE_FREE_PLACES = 2;
const LIVE_HORIZON_MS = 30 * MINUTE;

/** Окна, где свободно меньше двух мест, — «дата время: свободно N» для понятного сообщения теста. */
function crowdedWindows(stand: SimStand, now: number): string[] {
  const today = localDateKey(now, UTC_OFFSET_MIN);
  const tomorrow = localDateKey(now + DAY, UTC_OFFSET_MIN);
  const found: string[] = [];
  for (const date of [today, tomorrow]) {
    const { slots } = stand.day.services.booking.slots({ date, materialId: 'limestone' }, null);
    for (const slot of slots) {
      if (slot.start < now + LIVE_HORIZON_MS) continue;
      const free = slot.capacity - slot.booked;
      if (free < LIVE_FREE_PLACES) found.push(`${new Date(slot.start).toISOString()}: free ${free}`);
    }
  }
  return found;
}

describe('simulated demo day', () => {
  let stand: SimStand;
  let atHandover: VisitDTO[];
  let handedOver: EngineState;
  let visits: VisitDTO[];
  /** Окна без запаса для живой записи, замеченные по ходу дня (каждые полчаса с 07:40). */
  const crowded: string[] = [];

  beforeAll(async () => {
    stand = createSimStand();
    await runDay(stand, stand.at('07:40'), warmUpSchedule(stand.plan));
    atHandover = stand.day.services.dispatch.list({ date: stand.plan.dateKey });
    crowded.push(...crowdedWindows(stand, stand.at('07:40')));
    handedOver = stand.handOver();
    await runDay(stand, stand.at('22:30'), uniformSchedule(MINUTE, 2 * MINUTE), (now) =>
      crowded.push(...crowdedWindows(stand, now)),
    );
    visits = stand.day.services.dispatch.list({ date: stand.plan.dateKey });
  }, 240_000);

  afterAll(() => stand.close());

  it('warms the morning up to plausible states at 07:40 and hands it over with empty platforms', () => {
    const statuses = atHandover.map((v) => v.status);
    expect(statuses).toContain('completed');
    expect(statuses.some((s) => isOnSiteStatus(s) || s === 'arrived' || s === 'called')).toBe(true);
    expect(statuses).toContain('en_route');
    expect(statuses.filter((s) => s === 'booked').length).toBeGreaterThan(20);
    expect(handedOver.floor.occupiedPlatforms()).toEqual([]);
  });

  it('serves about 100 trucks through all channels (two places per window stay free for live bookings)', () => {
    expect(visits.length).toBeGreaterThanOrEqual(95);
    const channels = new Set(visits.map((v) => v.channel));
    for (const channel of ['app', 'sms', 'call', 'walk_in'] as const) expect(channels).toContain(channel);
    expect(visits.every((v) => v.simulated)).toBe(true);
  });

  it('completes at least 90 % of the visits that were not cancelled', () => {
    const live = visits.filter((v) => v.status !== 'cancelled');
    const completed = live.filter((v) => v.status === 'completed');
    expect(completed.length / live.length).toBeGreaterThanOrEqual(0.9);
  });

  it('keeps the pilot targets: by-slot share ≥ 75 % and gate wait < 30 min', () => {
    const { kpi } = stand.day.services.reports.snapshot();
    expect(kpi.bySlotPct).toBeGreaterThanOrEqual(75);
    expect(kpi.avgGateWaitMin).toBeLessThan(30);
    expect(kpi.avgGateWaitMin).toBeGreaterThan(0);
  });

  it('shows the AI at work: late trucks moved later, sup_north caught by CUSUM', () => {
    const since = stand.at('00:00');
    const decisions = stand.day.services.decisions.list({ since, limit: 1000 });
    expect(decisions.some((d) => d.kind === 'move_later')).toBe(true);
    expect(decisions.some((d) => d.kind === 'call')).toBe(true);
    const alerts = stand.day.services.alerts.list('all').filter((a) => a.at >= since);
    expect(alerts.some((a) => a.type === 'supplier_bias' && a.supplierId === 'sup_north')).toBe(true);
  });

  it('always leaves at least two free places for a live booking today (from now + 30 min) and tomorrow', () => {
    expect(crowded).toEqual([]);
  });

  it('makes no invalid transitions and throws no errors', () => {
    const stats = stand.day.engine.stats;
    expect(stats.errorsOf('invalid_transition')).toBe(0);
    expect(stats.unexpectedErrors).toBe(0);
    expect(stand.log.errors()).toEqual([]);
  });
});
