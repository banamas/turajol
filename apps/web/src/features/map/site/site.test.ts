import type { ScaleStateDTO, VisitDTO } from '@tz/shared';
import { describe, expect, it } from 'vitest';
import { distanceM, type LonLat } from '../geo/geodesy';
import { FIXTURE_SITE, ll } from '../testing/fixtureSite';
import { DEMO_NOW, makeVisit } from '../testing/visit';
import { planNodeRoute, planSitePath } from './paths';
import { SiteRouter } from './router';
import { allocateSpots, AT_BARRIER_MS, computeStations, queueSpot, type StationInput } from './stations';

const router = new SiteRouter(FIXTURE_SITE);

/** Каждая промежуточная точка пути лежит на проезде графа (не срезаем через здания). */
function onGraph(points: readonly LonLat[]): boolean {
  return points.every((p) => (router.snap(p)?.distanceM ?? Infinity) < 1);
}

/** Середины отрезков тоже на проездах (кроме первого и последнего — заезд на место). */
function segmentsOnGraph(points: readonly LonLat[]): boolean {
  for (let i = 2; i < points.length - 1; i++) {
    const a = points[i - 1]!;
    const b = points[i]!;
    const mid: LonLat = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
    if ((router.snap(mid)?.distanceM ?? Infinity) > 1) return false;
  }
  return true;
}

describe('граф проездов', () => {
  it('ищет кратчайший путь и въезжает через полосу въезда, а не выезда', () => {
    const path = router.path('junction', 'bay');
    expect(path).not.toBeNull();
    expect(path!.some((id) => id === 'gate_booked' || id === 'gate_walk_in')).toBe(true);
    expect(path).not.toContain('gate_exit');
  });

  it('выезжает только через полосу выезда', () => {
    const path = router.path('bay', 'junction');
    expect(path).toContain('gate_exit');
    expect(path).not.toContain('gate_booked');
    expect(path).not.toContain('gate_walk_in');
  });

  it('через шлагбаум въезда наружу не проехать', () => {
    expect(router.path('inside', 'booked_start')).not.toContain('gate_booked');
  });

  it('находит ближайший проезд к точке', () => {
    const snap = router.snap(ll(150, 0.5));
    expect(snap?.distanceM).toBeLessThan(1);
    expect([snap?.a, snap?.b].sort()).toEqual(['park_entry', 'park_exit']);
  });
});

describe('путь машины по территории', () => {
  const stall = FIXTURE_SITE.slots.parking[1]!;

  it('со стоянки к КПП: выезд в проезд, по проездам, заезд в очередь', () => {
    const target = { ...FIXTURE_SITE.slots.gateQueue.booked[1]!, node: 'gate_booked' };
    const plan = planSitePath(router, { at: stall.at, node: stall.node }, target)!;
    expect(plan).not.toBeNull();
    expect(distanceM(plan.points[0]!, stall.at)).toBeLessThan(0.5);
    expect(distanceM(plan.points[1]!, router.coord('park_a_2'))).toBeLessThan(0.5);
    expect(distanceM(plan.points[plan.points.length - 1]!, target.at)).toBeLessThan(0.5);
    expect(onGraph(plan.points.slice(1, -1))).toBe(true);
    expect(segmentsOnGraph(plan.points)).toBe(true);
    // Машина встала на полосе между началом полосы и шлагбаумом — отсюда и поедет дальше.
    expect(plan.restNode).toBe('booked_start');
  });

  it('от КПП на весы и к месту разгрузки — через платформу, без срезов', () => {
    const platform = { ...FIXTURE_SITE.slots.scales.wb1!.platform, node: 'wb1_w' };
    const toScale = planSitePath(router, { at: router.coord('gate_booked'), node: 'gate_booked' }, platform)!;
    expect(toScale.restNode).toBe('wb1_w');
    const bay = { ...FIXTURE_SITE.slots.bays.u_test!.spot, node: 'bay' };
    const toBay = planSitePath(router, { at: platform.at, node: toScale.restNode }, bay)!;
    expect(toBay.nodes).toContain('wb1_e');
    expect(toBay.nodes).toContain('road_bay');
    expect(segmentsOnGraph(toBay.points)).toBe(true);
  });

  it('встаёт в очередь, поравнявшись с ней, а не проезжает мимо и не возвращается', () => {
    const queue = { ...FIXTURE_SITE.slots.bays.u_test!.queue[0]!, node: 'bay' };
    const plan = planSitePath(router, { at: router.coord('east'), node: 'east' }, queue)!;
    expect(plan.nodes).not.toContain('road_bay');
    expect(plan.restNode).toBe('east');
  });

  it('с ходу продолжает к ближайшей вершине впереди', () => {
    const target = { ...FIXTURE_SITE.slots.hold.spots[0]!, node: 'hold' };
    const plan = planSitePath(router, { at: ll(305, 5), node: 'wb1_w', heading: true }, target)!;
    expect(plan.nodes[1]).toBe('wb1_w');
    expect(plan.nodes).toContain('inside');
  });

  it('выезд идёт по пути выезда до трассы', () => {
    const plan = planNodeRoute(router, { at: FIXTURE_SITE.slots.scales.wb1!.platform.at, node: 'wb1_w' }, FIXTURE_SITE.slots.exitPath)!;
    const names = plan.nodes.filter((n): n is string => n !== null);
    expect(names).toContain('gate_exit');
    expect(names).not.toContain('gate_booked');
    expect(names[names.length - 1]).toBe('junction');
  });
});

describe('места машин', () => {
  it('закрепляет места: старые сохраняются, новые получают первое свободное', () => {
    const first = allocateSpots(new Map(), ['a', 'b', 'c'], 3);
    expect([...first.values()]).toEqual([0, 1, 2]);
    const second = allocateSpots(first, ['b', 'c', 'd'], 3);
    expect(second.get('b')).toBe(1);
    expect(second.get('c')).toBe(2);
    expect(second.get('d')).toBe(0);
  });

  it('продолжает очередь за размеченными местами тем же шагом назад', () => {
    const spots = FIXTURE_SITE.slots.bays.u_test!.queue;
    const extra = queueSpot(spots, 2)!;
    expect(distanceM(extra.at, ll(430, 5))).toBeLessThan(0.5);
  });

  const scale = (overrides: Partial<ScaleStateDTO>): ScaleStateDTO => ({
    id: 'wb1',
    name: { ru: 'Весы', kk: 'Таразы', en: 'Scale' },
    kg: 0,
    stable: false,
    online: true,
    visitId: null,
    plate: null,
    step: 'idle',
    updatedAt: DEMO_NOW,
    ...overrides,
    sensors: overrides.sensors ?? null,
    captureBlock: overrides.captureBlock ?? null,
  });

  const input = (visits: VisitDTO[], extra: Partial<StationInput> = {}): StationInput => ({
    site: FIXTURE_SITE,
    visits,
    scales: {},
    materialPoint: () => 'u_test',
    now: DEMO_NOW,
    stalls: new Map(),
    holdSpots: new Map(),
    ...extra,
  });

  it('ставит машины по статусам в физические места', () => {
    const visits = [
      makeVisit({ id: 'parked', status: 'arrived', times: { ...makeVisit({ id: 'x' }).times, arrivedAt: DEMO_NOW - 60_000 } }),
      makeVisit({ id: 'called', status: 'called' }),
      makeVisit({ id: 'walkin', status: 'at_gate', channel: 'walk_in' }),
      makeVisit({ id: 'barrier', status: 'at_gate', weighbridgeId: 'wb1', times: { ...makeVisit({ id: 'x' }).times, gateInAt: DEMO_NOW - 10_000 } }),
      makeVisit({ id: 'toScale', status: 'at_gate', weighbridgeId: 'wb1', times: { ...makeVisit({ id: 'x' }).times, gateInAt: DEMO_NOW - AT_BARRIER_MS - 1 } }),
      makeVisit({ id: 'onScale', status: 'weigh_in', weighbridgeId: 'wb1' }),
      makeVisit({ id: 'unload', status: 'processing', times: { ...makeVisit({ id: 'x' }).times, processingAt: DEMO_NOW - 120_000 } }),
      makeVisit({ id: 'unload2', status: 'processing', times: { ...makeVisit({ id: 'x' }).times, processingAt: DEMO_NOW - 60_000 } }),
      makeVisit({ id: 'out', status: 'weigh_out' }),
      makeVisit({ id: 'held', status: 'hold' }),
      makeVisit({ id: 'road', status: 'en_route' }),
    ];
    const result = computeStations(input(visits, { scales: { wb1: scale({ visitId: 'onScale', kg: 32_000 }) } }));
    const kind = (id: string) => result.stations.get(id)?.kind;
    expect(kind('parked')).toBe('parking');
    expect(result.stations.get('parked')?.stall).toBe(1);
    expect(result.stations.get('called')).toMatchObject({ kind: 'gate_queue', lane: 'booked', queueIndex: 1 });
    expect(result.stations.get('barrier')).toMatchObject({ kind: 'gate_queue', lane: 'booked', queueIndex: 0 });
    expect(result.stations.get('walkin')).toMatchObject({ kind: 'gate_queue', lane: 'walk_in', queueIndex: 0 });
    expect(result.stations.get('toScale')).toMatchObject({ kind: 'scale_queue', scaleId: 'wb1', queueIndex: 0 });
    expect(result.stations.get('onScale')).toMatchObject({ kind: 'platform', scaleId: 'wb1' });
    expect(result.stations.get('unload')).toMatchObject({ kind: 'bay', bayId: 'u_test' });
    expect(result.stations.get('unload2')).toMatchObject({ kind: 'bay_queue', bayId: 'u_test', queueIndex: 0 });
    expect(kind('out')).toBe('exit_wait');
    expect(kind('held')).toBe('hold');
    expect(kind('road')).toBeUndefined();
  });

  it('машина на втором взвешивании стоит на платформе лицом на запад', () => {
    const v = makeVisit({ id: 'p', status: 'processing', weighbridgeId: 'wb1' });
    const result = computeStations(input([v], { scales: { wb1: scale({ visitId: 'p', kg: 15_000, step: 'second' }) } }));
    expect(result.stations.get('p')).toMatchObject({ kind: 'platform', node: 'wb1_e' });
    expect(result.stations.get('p')?.headingDeg).toBeCloseTo(270, 0);
  });

  it('пока на весах нет веса, машина под разгрузкой остаётся у места разгрузки', () => {
    const v = makeVisit({ id: 'p', status: 'processing', weighbridgeId: 'wb1' });
    const result = computeStations(input([v], { scales: { wb1: scale({ visitId: 'p', kg: 40, step: 'second' }) } }));
    expect(result.stations.get('p')?.kind).toBe('bay');
  });

  it('место на стоянке не меняется между расчётами', () => {
    const a = makeVisit({ id: 'a', status: 'arrived', times: { ...makeVisit({ id: 'x' }).times, arrivedAt: DEMO_NOW - 100 } });
    const b = makeVisit({ id: 'b', status: 'arrived', times: { ...makeVisit({ id: 'x' }).times, arrivedAt: DEMO_NOW - 50 } });
    const first = computeStations(input([a, b]));
    const second = computeStations(input([b], { stalls: first.stalls }));
    expect(second.stations.get('b')?.key).toBe(first.stations.get('b')?.key);
  });

  it('вызванные сверх очереди КПП ждут на своём месте стоянки', () => {
    const called = ['c1', 'c2', 'c3', 'c4'].map((id, i) =>
      makeVisit({ id, status: 'called', times: { ...makeVisit({ id: 'x' }).times, calledAt: DEMO_NOW - 1000 + i } }),
    );
    const result = computeStations(input(called));
    expect(result.stations.get('c3')?.kind).toBe('gate_queue');
    expect(result.stations.get('c4')?.kind).toBe('parking');
  });
});
