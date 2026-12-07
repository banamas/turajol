import type { AlertDTO, RouteDTO, SupplierDTO } from '@tz/shared';
import { describe, expect, it } from 'vitest';
import { distanceM } from '../geo/geodesy';
import { SiteRouter } from '../site/router';
import type { Station } from '../site/stations';
import { FIXTURE_SITE, ll } from '../testing/fixtureSite';
import { DEMO_NOW, makeVisit } from '../testing/visit';
import { TruckAnimator } from './animator';
import { createMotion, nextNodeAhead, sampleMotion } from './motion';
import { buildRouteTracks, locateOnRoute, toLonLat } from './routeTracks';
import { alertSeverityByVisit, arrivalOutlook, lateRisk, truckTone } from './style';
import { buildTargets } from './targets';

const router = new SiteRouter(FIXTURE_SITE);

/** Маршрут с юго-запада к съезду: [широта, долгота], как его хранит сервер. */
const route: RouteDTO = {
  id: 'r1',
  name: 'Карьер → завод',
  polyline: [ll(-2000, -2000), ll(-1000, -1000), ll(-1000, 0), ll(0, 0)].map(([lon, lat]) => [lat, lon] as [number, number]),
  lengthKm: 3.4,
  typicalMinutes: 5,
};
const tracks = buildRouteTracks([route], FIXTURE_SITE, router);
const routes = new Map(tracks.map((t) => [t.id, t]));
const suppliers = new Map<string, SupplierDTO>([
  ['sup', { id: 'sup', name: 'Карьер', bin: '1', kind: 'supplier', materialIds: [], routeId: 'r1', distanceKm: 3.4 }],
]);

describe('движение по линии', () => {
  it('проходит линию за заданное время и встаёт с курсом места', () => {
    const m = createMotion({ points: [ll(0, 0), ll(100, 0)], startMs: 0, durationMs: 1000, easing: 'linear', endHeading: 10 });
    expect(sampleMotion(m, 500).distance).toBeCloseTo(50, 0);
    const end = sampleMotion(m, 1500);
    expect(end.done).toBe(true);
    expect(end.heading).toBe(10);
  });

  it('по участкам с разной скоростью: трасса быстрее территории', () => {
    const m = createMotion({
      points: [ll(0, 0), ll(900, 0), ll(1000, 0)],
      startMs: 0,
      durationMs: 1000,
      easing: 'linear',
      legs: [
        { lengthM: 900, time: 1 },
        { lengthM: 100, time: 1 },
      ],
    });
    expect(sampleMotion(m, 500).distance).toBeCloseTo(900, -1);
    expect(sampleMotion(m, 750).distance).toBeCloseTo(950, -1);
  });

  it('знает ближайшую вершину впереди', () => {
    const m = createMotion({ points: [ll(0, 0), ll(10, 0), ll(20, 0)], nodes: [null, null, 'n2'], startMs: 0, durationMs: 1 });
    expect(nextNodeAhead(m, 5)).toEqual({ node: 'n2', lead: [ll(10, 0)] });
  });
});

describe('маршруты', () => {
  it('переворачивает [широта, долгота] в [долгота, широта] и дописывает подъезд до КПП', () => {
    expect(toLonLat([[49.5, 73.3]])).toEqual([[73.3, 49.5]]);
    const track = tracks[0]!;
    expect(track.junctionDistance).toBeCloseTo(track.line.length, 0);
    expect(distanceM(track.display[track.display.length - 1]!, router.coord('gate_booked'))).toBeLessThan(0.5);
  });

  it('проецирует GPS на маршрут, а далёкую точку не привязывает', () => {
    const located = locateOnRoute(tracks[0]!, ll(-1010, -500));
    expect(located).not.toBeNull();
    expect(located!.distance).toBeGreaterThan(1414);
    expect(locateOnRoute(tracks[0]!, ll(5000, 5000))).toBeNull();
  });
});

describe('цвет машины', () => {
  const settings = { pLateThreshold: 0.8, graceMin: 15 };
  const window = { slotStart: DEMO_NOW, slotEnd: DEMO_NOW + 30 * 60_000 };

  it('уровень риска словами по порогу планировщика', () => {
    expect(lateRisk(0.1, 0.8)).toBe('low');
    expect(lateRisk(0.5, 0.8)).toBe('medium');
    expect(lateRisk(0.86, 0.8)).toBe('high');
  });

  it('успевает / риск / опоздает / окна нет', () => {
    const eta = makeVisit({ id: 'x' }).eta;
    expect(arrivalOutlook(makeVisit({ id: 'a', ...window, eta: { ...eta, at: DEMO_NOW + 10 * 60_000, pLate: 0.05 } }), settings)).toBe('on_time');
    expect(arrivalOutlook(makeVisit({ id: 'b', ...window, eta: { ...eta, at: DEMO_NOW + 20 * 60_000, pLate: 0.5 } }), settings)).toBe('at_risk');
    expect(arrivalOutlook(makeVisit({ id: 'c', ...window, eta: { ...eta, at: DEMO_NOW + 60 * 60_000, pLate: 0.95 } }), settings)).toBe('late');
    expect(arrivalOutlook(makeVisit({ id: 'd' }), settings)).toBe('no_window');
  });

  it('приезд после конца окна, но в пределах допуска — риск, а не «успевает»', () => {
    const eta = makeVisit({ id: 'x' }).eta;
    const inGrace = makeVisit({ id: 'g', ...window, eta: { ...eta, at: window.slotEnd + 10 * 60_000, pLate: 0.05 } });
    expect(arrivalOutlook(inGrace, settings)).toBe('at_risk');
    expect(truckTone({ ...inGrace, status: 'en_route' }, undefined, settings)).toBe('attention');
    const atEnd = makeVisit({ id: 'e', ...window, eta: { ...eta, at: window.slotEnd, pLate: 0.05 } });
    expect(arrivalOutlook(atEnd, settings)).toBe('on_time');
  });

  it('красный — нужно действие, янтарный — внимание, синий — процесс, серый — ждёт, зелёный — выехал', () => {
    expect(truckTone(makeVisit({ id: 'h', status: 'hold' }), undefined, settings)).toBe('action');
    expect(truckTone(makeVisit({ id: 'b', status: 'en_route', breakdownAt: DEMO_NOW }), undefined, settings)).toBe('action');
    expect(truckTone(makeVisit({ id: 'w', status: 'weigh_out' }), 'warning', settings)).toBe('attention');
    expect(truckTone(makeVisit({ id: 'e', status: 'en_route', ...window }), undefined, settings)).toBe('process');
    expect(truckTone(makeVisit({ id: 'p', status: 'arrived' }), undefined, settings)).toBe('wait');
    expect(truckTone(makeVisit({ id: 'c', status: 'completed' }), undefined, settings)).toBe('done');
    expect(truckTone(makeVisit({ id: 'g', status: 'weigh_in' }), 'critical', settings)).toBe('action');
  });

  it('берёт самую серьёзную незакрытую тревогу рейса', () => {
    const alert = (id: string, severity: AlertDTO['severity'], status: AlertDTO['status']): AlertDTO => ({
      id,
      at: DEMO_NOW,
      type: 'weight_discrepancy',
      severity,
      status,
      visitId: 'v',
      plate: null,
      materialId: null,
      supplierId: null,
      params: {},
      ackBy: null,
      ackAt: null,
    });
    const map = alertSeverityByVisit([alert('1', 'warning', 'open'), alert('2', 'critical', 'resolved'), alert('3', 'info', 'ack')]);
    expect(map.get('v')).toBe('warning');
  });
});

describe('анимация машин', () => {
  const station = (key: string, at = FIXTURE_SITE.slots.parking[0]!): Station => ({
    key,
    kind: 'parking',
    at: at.at,
    headingDeg: at.headingDeg,
    node: FIXTURE_SITE.slots.parking[0]!.node,
  });

  it('новую машину ставит сразу, без въезда', () => {
    const animator = new TruckAnimator({ site: FIXTURE_SITE, router, routes });
    animator.update([{ kind: 'site', visitId: 'v', station: station('stall:1') }], 0, 10);
    expect(animator.isAnimating(0)).toBe(false);
    expect(distanceM(animator.frames(0)[0]!.at, FIXTURE_SITE.slots.parking[0]!.at)).toBeLessThan(0.5);
  });

  it('в пути едет по маршруту между отметками GPS', () => {
    const animator = new TruckAnimator({ site: FIXTURE_SITE, router, routes });
    animator.update([{ kind: 'route', visitId: 'v', routeId: 'r1', distance: 0, estimated: false }], 0, 10);
    animator.update([{ kind: 'route', visitId: 'v', routeId: 'r1', distance: 2000, estimated: false }], 2000, 10);
    expect(animator.isAnimating(2500)).toBe(true);
    const mid = animator.frames(3000)[0]!;
    // Середина пути лежит на линии маршрута (на изломе ll(-1000,-1000) — не срезая угол).
    expect(locateOnRoute(tracks[0]!, mid.at)!.distance).toBeGreaterThan(500);
    const end = animator.frames(10_000)[0]!;
    expect(locateOnRoute(tracks[0]!, end.at)!.distance).toBeCloseTo(2000, -1);
  });

  it('приехав, доезжает до съезда и по проездам — на стоянку', () => {
    const animator = new TruckAnimator({ site: FIXTURE_SITE, router, routes });
    animator.update([{ kind: 'route', visitId: 'v', routeId: 'r1', distance: 3000, estimated: false }], 0, 10);
    animator.update([{ kind: 'site', visitId: 'v', station: station('stall:1') }], 1000, 10);
    expect(animator.isAnimating(1100)).toBe(true);
    const final = animator.frames(60_000)[0]!;
    expect(final.onSite).toBe(true);
    expect(distanceM(final.at, FIXTURE_SITE.slots.parking[0]!.at)).toBeLessThan(0.5);
  });

  it('со стоянки к КПП — движение, по завершении рейса — выезд и исчезновение', () => {
    const animator = new TruckAnimator({ site: FIXTURE_SITE, router, routes });
    animator.update([{ kind: 'site', visitId: 'v', station: station('stall:1') }], 0, 10);
    const gate: Station = { key: 'gate:booked:0', kind: 'gate_queue', ...FIXTURE_SITE.slots.gateQueue.booked[0]!, node: 'gate_booked' };
    animator.update([{ kind: 'site', visitId: 'v', station: gate }], 100, 10);
    expect(animator.isAnimating(200)).toBe(true);
    expect(distanceM(animator.frames(30_000)[0]!.at, gate.at)).toBeLessThan(0.5);
    animator.update([{ kind: 'exit', visitId: 'v' }], 31_000, 10);
    expect(animator.frames(31_500)).toHaveLength(1);
    expect(animator.frames(120_000)).toHaveLength(0);
  });

  it('пропавший из данных рейс убирает, завершённый без истории не рисует', () => {
    const animator = new TruckAnimator({ site: FIXTURE_SITE, router, routes });
    animator.update([{ kind: 'site', visitId: 'v', station: station('stall:1') }, { kind: 'exit', visitId: 'old' }], 0, 10);
    expect(animator.frames(0).map((f) => f.id)).toEqual(['v']);
    animator.update([], 10, 10);
    expect(animator.frames(10)).toHaveLength(0);
  });
});

describe('цели анимации из рейсов', () => {
  it('в пути — по GPS на маршруте, без GPS — по остатку пути, записанные — не рисуются', () => {
    const eta = makeVisit({ id: 'x' }).eta;
    const [lon, lat] = ll(-1000, -500);
    const targets = buildTargets({
      visits: [
        makeVisit({ id: 'gps', status: 'en_route', supplierId: 'sup', eta: { ...eta, lat, lon } }),
        makeVisit({ id: 'tap', status: 'en_route', supplierId: 'sup', eta: { ...eta, distanceKm: 1 } }),
        makeVisit({ id: 'booked', status: 'booked', supplierId: 'sup' }),
        makeVisit({ id: 'done', status: 'completed' }),
      ],
      stations: new Map(),
      routes,
      suppliers,
    });
    expect(targets.map((t) => [t.visitId, t.kind])).toEqual([
      ['gps', 'route'],
      ['tap', 'route'],
      ['done', 'exit'],
    ]);
    const tap = targets[1];
    expect(tap?.kind === 'route' && tap.estimated).toBe(true);
  });
});

describe('маршрут, который сервер довёл до ворот (дорога + подъезд)', () => {
  const toGate: RouteDTO = {
    id: 'r2',
    name: 'Карьер → КПП',
    polyline: [ll(-2000, 0), ll(0, 0), ll(100, 0), ll(180, 0), ll(260, 0)].map(([lon, lat]) => [lat, lon] as [number, number]),
    lengthKm: 2.3,
    typicalMinutes: 4,
  };
  const [track] = buildRouteTracks([toGate], FIXTURE_SITE, router);
  const gateRoutes = new Map([[track!.id, track!]]);
  const stall: Station = { key: 'stall:1', kind: 'parking', ...FIXTURE_SITE.slots.parking[0]!, node: 'park_a_1' };

  it('знает, где на маршруте съезд, и не дописывает подъезд второй раз', () => {
    expect(track!.junctionDistance).toBeCloseTo(2000, -1);
    expect(track!.display).toHaveLength(5);
  });

  it('до съезда едет по трассе, после — по проездам на стоянку', () => {
    const animator = new TruckAnimator({ site: FIXTURE_SITE, router, routes: gateRoutes });
    animator.update([{ kind: 'route', visitId: 'v', routeId: 'r2', distance: 1500, estimated: false }], 0, 10);
    animator.update([{ kind: 'site', visitId: 'v', station: stall }], 100, 10);
    // В начале движения машина ещё на трассе, до съезда.
    const early = animator.frames(300)[0]!;
    expect(early.at[0]).toBeLessThan(ll(0, 0)[0]);
    expect(early.onSite).toBe(true);
    expect(distanceM(animator.frames(60_000)[0]!.at, stall.at)).toBeLessThan(0.5);
  });

  it('уже на подъездной дороге — вливается в ближайший проезд без возврата к трассе', () => {
    const animator = new TruckAnimator({ site: FIXTURE_SITE, router, routes: gateRoutes });
    animator.update([{ kind: 'route', visitId: 'v', routeId: 'r2', distance: 2150, estimated: false }], 0, 10);
    animator.update([{ kind: 'site', visitId: 'v', station: stall }], 100, 10);
    const samples = [200, 1000, 2000, 4000].map((t) => animator.frames(t)[0]!.at);
    // Ни одна точка не уходит западнее съезда (u < 0).
    for (const p of samples) expect(p[0]).toBeGreaterThan(ll(-1, 0)[0]);
    expect(distanceM(animator.frames(60_000)[0]!.at, stall.at)).toBeLessThan(0.5);
  });
});
