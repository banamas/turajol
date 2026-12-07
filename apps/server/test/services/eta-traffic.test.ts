/**
 * Пробки в прогнозе прибытия: пока обновления приходят по расписанию, коэффициент между ними
 * не «стареет» — иначе «Приедете через …» у едущей машины скакало бы пилой (21 → 18 → 20 → 22 мин).
 * Стареет к 1 только кеш, который вовремя не обновился (источник молчит).
 */
import { afterEach, describe, expect, it } from 'vitest';
import { MINUTE } from '@tz/shared';
import type { TrafficEstimate, TrafficProvider, TrafficQuery } from '../../src/adapters/types';
import { createHarness, type Harness } from './harness';

/** Источник пробок с постоянным коэффициентом; answering = false — отвечает «нет данных». */
class SteadyTraffic implements TrafficProvider {
  readonly kind = 'sim' as const;
  answering = true;
  constructor(private readonly factor: number) {}

  isAvailable(): boolean {
    return true;
  }

  getFactor(query: TrafficQuery): Promise<TrafficEstimate | null> {
    if (!this.answering) return Promise.resolve(null);
    return Promise.resolve({
      routeId: query.routeId,
      factor: this.factor,
      at: 0,
      source: 'sim',
      liveSec: null,
      freeFlowSec: null,
    });
  }
}

let h: Harness;
afterEach(() => h.close());

const settle = () => new Promise((resolve) => setImmediate(resolve));

describe('коэффициент пробок в прогнозе', () => {
  it('обновляется по расписанию — держится ровно; источник замолчал — плавно стареет к 1', async () => {
    const traffic = new SteadyTraffic(1.5);
    h = createHarness({ traffic });
    const route = h.services.eta.routeForSupplier('sup_clay2')!.row.id;
    const from = h.services.eta.destination;
    const factor = async () => {
      const f = h.services.eta.trafficFactor(route, from);
      await settle();
      return f;
    };

    expect(await factor()).toBeNull();
    const seen: number[] = [];
    for (let i = 0; i < 24; i++) {
      h.advance(MINUTE / 2);
      seen.push((await factor())!);
    }
    // Раньше между обновлениями раз в 3 мин он сползал 1.5 → 1.35 и прыгал обратно.
    expect(Math.min(...seen)).toBeCloseTo(1.5, 9);
    expect(Math.max(...seen)).toBeCloseTo(1.5, 9);

    traffic.answering = false;
    h.advance(3 * MINUTE);
    expect(await factor()).toBeCloseTo(1.5, 1);
    h.advance(5 * MINUTE);
    const stale = (await factor())!;
    expect(stale).toBeLessThan(1.5);
    expect(stale).toBeGreaterThan(1);
    h.advance(10 * MINUTE);
    expect(await factor()).toBe(1);
  });
});
