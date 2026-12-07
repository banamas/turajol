import { describe, expect, it } from 'vitest';
import { FixedClock } from '../../src/core/clock';
import { ConnectivityMonitor } from '../../src/adapters/connectivity';
import { dailyCongestion, routeCongestion } from '../../src/adapters/traffic/congestion-profile';
import { SimTrafficProvider } from '../../src/adapters/traffic/sim-traffic';
import { parseTwoGisDurationSec, TwoGisTrafficProvider } from '../../src/adapters/traffic/twogis-traffic';
import type { TrafficQuery } from '../../src/adapters/types';
import type { FetchFn } from '../../src/adapters/util/http';
import { createTestLogger, jsonResponse } from './helpers';

const UTC5 = 300;
/** Местное время завода (UTC+5) в понедельник 30.11.2026. */
const local = (hour: number, minute = 0) => Date.UTC(2026, 10, 30, hour - 5, minute);
/** От места погрузки «СтройБетон» (демо) к воротам демо-завода у трассы KAZ01. */
const QUERY: TrafficQuery = {
  routeId: 'r_cus_beton',
  from: { lat: 49.78664, lon: 72.87889 },
  to: { lat: 49.4895, lon: 73.2984 },
};

describe('профиль пробок', () => {
  it('пики утром и вечером, ночью свободно', () => {
    expect(dailyCongestion(8 * 60 + 30)).toBeCloseTo(1.4);
    expect(dailyCongestion(18 * 60 + 30)).toBeCloseTo(1.45);
    expect(dailyCongestion(3 * 60)).toBeLessThan(1);
  });

  it('детерминирован и обрезан до [0.8, 2.0]', () => {
    for (let h = 0; h < 24; h++) {
      const f = routeCongestion('r_sup_north', local(h), UTC5);
      expect(f).toBe(routeCongestion('r_sup_north', local(h), UTC5));
      expect(f).toBeGreaterThanOrEqual(0.8);
      expect(f).toBeLessThanOrEqual(2);
    }
    expect(routeCongestion('r_sup_north', local(8, 30), UTC5)).toBeGreaterThan(routeCongestion('r_sup_north', local(3), UTC5));
  });
});

describe('SimTrafficProvider', () => {
  it('отдаёт коэффициент, учитывает инцидент, без интернета — null', async () => {
    const clock = new FixedClock(local(11));
    const connectivity = new ConnectivityMonitor(createTestLogger());
    const traffic = new SimTrafficProvider({ clock, connectivity, utcOffsetMin: UTC5 });
    const base = (await traffic.getFactor(QUERY))!;
    expect(base).toMatchObject({ routeId: 'r_cus_beton', source: 'sim', at: local(11), liveSec: null });

    traffic.addIncident('r_cus_beton', 1.5, local(12));
    const jammed = (await traffic.getFactor(QUERY))!;
    expect(jammed.factor).toBeCloseTo(Math.min(2, base.factor * 1.5));
    expect(traffic.activeIncidents()).toHaveLength(1);

    clock.set(local(12, 1));
    expect(traffic.activeIncidents()).toHaveLength(0);

    connectivity.setOnline(false);
    expect(traffic.isAvailable()).toBe(false);
    await expect(traffic.getFactor(QUERY)).resolves.toBeNull();
    // Мир симуляции пробки «чувствует» и без нашего интернета.
    expect(traffic.factorAt('r_cus_beton', local(12, 1))).toBeGreaterThan(0);
  });
});

describe('TwoGisTrafficProvider', () => {
  interface Call {
    trafficMode: string;
    utc: number | undefined;
  }

  function setup(respond: (call: Call) => Response | Promise<Response>) {
    const calls: Call[] = [];
    let realNow = local(10);
    const fetchFn: FetchFn = async (_input, init) => {
      const body = JSON.parse(String(init?.body)) as { traffic_mode: string; utc?: number };
      const call = { trafficMode: body.traffic_mode, utc: body.utc };
      calls.push(call);
      return respond(call);
    };
    const connectivity = new ConnectivityMonitor(createTestLogger());
    const provider = new TwoGisTrafficProvider({
      apiKey: 'demo-key',
      clock: new FixedClock(123),
      connectivity,
      log: createTestLogger(),
      utcOffsetMin: UTC5,
      fetchFn,
      realNow: () => realNow,
    });
    return { provider, calls, connectivity, advance: (ms: number) => (realNow += ms) };
  }

  const durations = (call: Call) =>
    jsonResponse({ status: 'OK', result: [{ total_duration: call.trafficMode === 'jam' ? 3_900 : 3_000 }] });

  it('factor = T_live / T_freeflow, свободный поток — статистика на 03:00', async () => {
    const { provider, calls } = setup(durations);
    const estimate = await provider.getFactor(QUERY);
    expect(estimate).toMatchObject({ factor: 1.3, liveSec: 3_900, freeFlowSec: 3_000, source: '2gis', at: 123 });
    const night = calls.find((c) => c.trafficMode === 'statistics')!;
    expect(night.utc).toBe(Date.UTC(2026, 10, 30, 22, 0) / 1_000); // 03:00 следующего дня по заводу
  });

  it('кэширует 10 минут и объединяет одновременные запросы', async () => {
    const { provider, calls, advance } = setup(durations);
    await Promise.all([provider.getFactor(QUERY), provider.getFactor(QUERY)]);
    expect(calls).toHaveLength(2);
    advance(9 * 60_000);
    await provider.getFactor(QUERY);
    expect(calls).toHaveLength(2);
    advance(2 * 60_000);
    await provider.getFactor(QUERY);
    expect(calls.map((c) => c.trafficMode)).toEqual(['jam', 'statistics', 'jam']); // свободный поток — из суточного кэша
  });

  it('обрезает коэффициент до 2.0', async () => {
    const { provider } = setup((call) =>
      jsonResponse({ result: [{ total_duration: call.trafficMode === 'jam' ? 10_000 : 1_000 }] }),
    );
    expect((await provider.getFactor(QUERY))!.factor).toBe(2);
  });

  it('любая ошибка → null и пауза перед следующей попыткой; офлайн → null без запроса', async () => {
    const { provider, calls, advance, connectivity } = setup(() => new Response('{"message":"key"}', { status: 403 }));
    await expect(provider.getFactor(QUERY)).resolves.toBeNull();
    const afterFailure = calls.length;
    await expect(provider.getFactor(QUERY)).resolves.toBeNull();
    expect(calls).toHaveLength(afterFailure);
    advance(61_000);
    connectivity.setOnline(false);
    await expect(provider.getFactor(QUERY)).resolves.toBeNull();
    expect(calls).toHaveLength(afterFailure);
  });

  it('разбор ответа защищён от неожиданных форм', () => {
    expect(parseTwoGisDurationSec({ result: [{ total_duration: 61 }] })).toBe(61);
    expect(() => parseTwoGisDurationSec({ status: 'FAIL' })).toThrow();
    expect(() => parseTwoGisDurationSec({ result: [] })).toThrow();
    expect(() => parseTwoGisDurationSec({ result: [{ total_duration: '61' }] })).toThrow();
    expect(() => parseTwoGisDurationSec(null)).toThrow();
  });
});
