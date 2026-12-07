/**
 * Машино-место от сервера (VisitDTO.parkingStall): диспетчер видит машину там же, где водителю сказано встать.
 */
import { describe, expect, it } from 'vitest';
import { FIXTURE_SITE } from '../testing/fixtureSite';
import { DEMO_NOW, makeVisit } from '../testing/visit';
import { computeStations } from './stations';

const input = (visits: Parameters<typeof computeStations>[0]['visits'], stalls = new Map<string, number>()) => ({
  site: FIXTURE_SITE,
  visits,
  scales: {},
  materialPoint: () => null,
  now: DEMO_NOW,
  stalls,
  holdSpots: new Map<string, number>(),
});

describe('место на стоянке от сервера', () => {
  it('ставит машину на закреплённое сервером место', () => {
    const visit = makeVisit({ id: 'a', status: 'arrived', parkingStall: 3 });
    const { stations } = computeStations(input([visit]));
    expect(stations.get('a')?.stall).toBe(3);
    expect(stations.get('a')?.key).toBe('stall:stall_3');
  });

  it('место сервера важнее памяти карты: другая машина уступает его', () => {
    const early = makeVisit({ id: 'a', status: 'arrived', times: { ...makeVisit({ id: 'x' }).times, arrivedAt: DEMO_NOW - 60_000 } });
    const fixed = makeVisit({ id: 'b', status: 'arrived', parkingStall: 1 });
    // Карта раньше поставила «a» на место 1, но сервер закрепил место 1 за «b».
    const { stations } = computeStations(input([early, fixed], new Map([['a', 0]])));
    expect(stations.get('b')?.stall).toBe(1);
    expect(stations.get('a')?.stall).not.toBe(1);
  });

  it('без места от сервера — как раньше, первое свободное', () => {
    const { stations } = computeStations(input([makeVisit({ id: 'a', status: 'arrived' })]));
    expect(stations.get('a')?.stall).toBe(1);
  });
});
