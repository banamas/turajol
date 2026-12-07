import { MINUTE, type RouteDTO, type SiteDTO } from '@tz/shared';
import { describe, expect, it } from 'vitest';
import { distanceM, type LonLat } from '@/features/map/geo/geodesy';
import { SiteRouter } from '@/features/map/site/router';
import { FIXTURE_SITE, ll } from '@/features/map/testing/fixtureSite';
import { DEMO_NOW, makeVisit } from '@/features/map/testing/visit';
import { buildRouteTracks } from '@/features/map/trucks/routeTracks';
import { instructionKind } from './instruction';
import { buildTripScene, framePoints, type SceneInput } from './tripScene';
import { roadLeft, roadPill } from './tripPill';

/** Площадка с объектами генплана: машино-места, весы, место разгрузки, шлагбаумы, площадка проверки. */
const SITE: SiteDTO = {
  ...FIXTURE_SITE,
  features: [
    { type: 'Feature', id: 'parking', geometry: { type: 'Polygon', coordinates: [[ll(100, 25), ll(180, 25), ll(180, 60), ll(100, 60), ll(100, 25)]] }, properties: { kind: 'parking', name: null, heightM: null, widthM: null, pointId: 'parking', materialId: null, lane: null } },
    ...[1, 2, 3].map((n) => ({
      type: 'Feature' as const,
      id: `stall_${n}`,
      geometry: { type: 'Polygon' as const, coordinates: [[ll(100 + n * 10, 40), ll(104 + n * 10, 40), ll(104 + n * 10, 50), ll(100 + n * 10, 50), ll(100 + n * 10, 40)]] },
      properties: { kind: 'stall' as const, name: null, heightM: null, widthM: null, pointId: null, materialId: null, lane: null },
    })),
    { type: 'Feature', id: 'wb1_platform', geometry: { type: 'Polygon', coordinates: [[ll(326, 3), ll(344, 3), ll(344, 7), ll(326, 7), ll(326, 3)]] }, properties: { kind: 'weighbridge', name: null, heightM: null, widthM: null, pointId: 'wb1', materialId: null, lane: null } },
    { type: 'Feature', id: 'bay_u_test', geometry: { type: 'Polygon', coordinates: [[ll(495, 15), ll(505, 15), ll(505, 25), ll(495, 25), ll(495, 15)]] }, properties: { kind: 'bay', name: null, heightM: null, widthM: null, pointId: 'u_test', materialId: null, lane: null } },
    { type: 'Feature', id: 'barrier_booked', geometry: { type: 'LineString', coordinates: [ll(260, 4), ll(260, 8)] }, properties: { kind: 'barrier', name: null, heightM: null, widthM: null, pointId: 'gate1', materialId: null, lane: 'booked' } },
    { type: 'Feature', id: 'barrier_exit', geometry: { type: 'LineString', coordinates: [ll(260, -8), ll(260, -4)] }, properties: { kind: 'barrier', name: null, heightM: null, widthM: null, pointId: 'gate1', materialId: null, lane: 'exit' } },
    { type: 'Feature', id: 'hold_area', geometry: { type: 'Polygon', coordinates: [[ll(290, 35), ll(310, 35), ll(310, 45), ll(290, 45), ll(290, 35)]] }, properties: { kind: 'hold_area', name: null, heightM: null, widthM: null, pointId: null, materialId: null, lane: null } },
  ],
};

/** Маршрут поставщика: 5 км на запад от съезда, кончается у съезда. */
const ROUTE: RouteDTO = {
  id: 'route_sup_north',
  name: 'Север',
  polyline: [ll(-5000, 0), ll(-2500, 300), ll(0, 0)].map(([lon, lat]) => [lat, lon] as [number, number]),
  lengthKm: 5.1,
  typicalMinutes: 6,
} as RouteDTO;

const router = new SiteRouter(SITE);
const track = buildRouteTracks([ROUTE], SITE, router)[0]!;

function input(overrides: Parameters<typeof makeVisit>[0]): SceneInput {
  const visit = makeVisit({ slotStart: DEMO_NOW + 60 * MINUTE, slotEnd: DEMO_NOW + 90 * MINUTE, ...overrides });
  return {
    visit,
    kind: instructionKind(visit, DEMO_NOW, null),
    site: SITE,
    track,
    router,
    materialPoint: () => 'u_test',
  };
}

const near = (a: LonLat, b: LonLat, m = 1) => distanceM(a, b) < m;

describe('карта рейса: сцена по этапу', () => {
  it('нет рейса — завод целиком, без машины и маршрута', () => {
    const scene = buildTripScene({ ...input({ id: 'v' }), visit: null, kind: null });
    expect(scene.camera).toBe('plant');
    expect(scene.truck).toBeNull();
    expect(framePoints(scene)).toEqual([]);
  });

  it('до выезда — весь маршрут до КПП от точки отправления, камера на маршрут', () => {
    const scene = buildTripScene(input({ id: 'v', status: 'booked' }));
    expect(scene.camera).toBe('route');
    expect(scene.passed).toBeNull();
    expect(scene.ahead?.length).toBeGreaterThan(2);
    // Маршрут дорисован до ворот по графу площадки.
    expect(near(scene.route![scene.route!.length - 1]!, router.coord('gate_booked'))).toBe(true);
    expect(near(scene.origin!, scene.route![0]!)).toBe(true);
    // Машины на карте до выезда нет — начало показывает пин «откуда».
    expect(scene.truck).toBeNull();
  });

  it('в пути по GPS — машина на линии, пройденное отдельно от оставшегося', () => {
    const gps = ll(-2500, 290);
    const scene = buildTripScene(input({ id: 'v', status: 'en_route', eta: { ...makeVisit({ id: 'x' }).eta, lat: gps[1], lon: gps[0] } }));
    expect(scene.camera).toBe('truck');
    expect(scene.truck?.estimated).toBe(false);
    // Притянута к маршруту (точка маршрута — в 10 м севернее).
    expect(distanceM(scene.truck!.at, ll(-2500, 300))).toBeLessThan(15);
    const lastPassed = scene.passed![scene.passed!.length - 1]!;
    expect(near(lastPassed, scene.ahead![0]!)).toBe(true);
    expect(framePoints(scene)[0]).toEqual(scene.truck!.at);
  });

  it('в пути без GPS — по остатку пути, место примерное', () => {
    const scene = buildTripScene(input({ id: 'v', status: 'en_route', eta: { ...makeVisit({ id: 'x' }).eta, distanceKm: 1 } }));
    expect(scene.truck?.estimated).toBe(true);
    const left = scene.ahead!.reduce((sum, p, i, arr) => (i === 0 ? 0 : sum + distanceM(arr[i - 1]!, p)), 0);
    expect(Math.abs(left - 1000)).toBeLessThan(5);
  });

  it('на стоянке — своё место подсвечено, машина на нём', () => {
    const scene = buildTripScene(input({ id: 'v', status: 'arrived', parkingStall: 2 }));
    expect(scene.camera).toBe('site');
    expect(scene.stall).toMatchObject({ number: 2, featureId: 'stall_2' });
    expect(scene.target).toMatchObject({ kind: 'stall', featureId: 'stall_2' });
    expect(near(scene.truck!.at, SITE.slots.parking[1]!.at)).toBe(true);
    expect(scene.path).toBeNull();
  });

  it('место не закреплено — подсвечена стоянка целиком', () => {
    const scene = buildTripScene(input({ id: 'v', status: 'arrived' }));
    expect(scene.stall).toBeNull();
    expect(scene.target).toMatchObject({ kind: 'parking', featureId: 'parking' });
  });

  it('вызвали — путь от места до полосы «По записи», цель — шлагбаум полосы', () => {
    const scene = buildTripScene(input({ id: 'v', status: 'called', parkingStall: 1 }));
    expect(scene.target).toMatchObject({ kind: 'lane', featureId: 'barrier_booked' });
    expect(near(scene.path![0]!, SITE.slots.parking[0]!.at)).toBe(true);
    expect(near(scene.path![scene.path!.length - 1]!, router.coord('gate_booked'))).toBe(true);
  });

  it('проехал КПП — путь к своим весам', () => {
    const scene = buildTripScene(input({ id: 'v', status: 'at_gate', weighbridgeId: 'wb1' }));
    expect(scene.target).toMatchObject({ kind: 'scale', featureId: 'wb1_platform' });
    expect(near(scene.path![scene.path!.length - 1]!, SITE.slots.scales.wb1!.platform.at)).toBe(true);
  });

  it('вес записан — путь с весов к месту разгрузки; на месте — без пути', () => {
    const weighed = makeVisit({ id: 'x' }).times;
    const onScale = buildTripScene(input({ id: 'v', status: 'weigh_in', weighbridgeId: 'wb1', times: { ...weighed, weigh1At: DEMO_NOW } }));
    expect(onScale.target).toMatchObject({ kind: 'bay', featureId: 'bay_u_test' });
    expect(near(onScale.path![onScale.path!.length - 1]!, SITE.slots.bays.u_test!.spot.at)).toBe(true);
    const atBay = buildTripScene(input({ id: 'v', status: 'processing', pointId: 'u_test' }));
    expect(atBay.path).toBeNull();
    expect(near(atBay.truck!.at, SITE.slots.bays.u_test!.spot.at)).toBe(true);
  });

  it('разгрузка окончена — путь на второе взвешивание; после него — к выезду', () => {
    const toScale = buildTripScene(input({ id: 'v', status: 'processing', pointId: 'u_test', weighbridgeId: 'wb1' }));
    expect(toScale.target?.kind).toBe('scale');
    expect(toScale.path?.length).toBeGreaterThan(1);
    const times = { ...makeVisit({ id: 'x' }).times, weigh2At: DEMO_NOW };
    const exit = buildTripScene(input({ id: 'v', status: 'weigh_out', weighbridgeId: 'wb1', times }));
    expect(exit.target).toMatchObject({ kind: 'exit', featureId: 'barrier_exit' });
    expect(near(exit.path![exit.path!.length - 1]!, router.coord('gate_exit'))).toBe(true);
  });

  it('проверка — площадка проверки', () => {
    const scene = buildTripScene(input({ id: 'v', status: 'hold' }));
    expect(scene.target).toMatchObject({ kind: 'hold', featureId: 'hold_area' });
  });

  it('запись отменена — маршрут серым, без машины', () => {
    const scene = buildTripScene(input({ id: 'v', status: 'cancelled' }));
    expect(scene.ahead).toBeNull();
    expect(scene.passed).toEqual(scene.route);
    expect(scene.truck).toBeNull();
  });

  it('рейс завершён — весь маршрут, без машины', () => {
    const scene = buildTripScene(input({ id: 'v', status: 'completed' }));
    expect(scene.camera).toBe('route');
    expect(scene.truck).toBeNull();
    expect(scene.ahead).toEqual(scene.route);
  });

  it('новый этап — новый ключ кадра; новая точка GPS — тот же', () => {
    const a = buildTripScene(input({ id: 'v', status: 'en_route', eta: { ...makeVisit({ id: 'x' }).eta, distanceKm: 3 } }));
    const b = buildTripScene(input({ id: 'v', status: 'en_route', eta: { ...makeVisit({ id: 'x' }).eta, distanceKm: 2 } }));
    const c = buildTripScene(input({ id: 'v', status: 'arrived', parkingStall: 1 }));
    expect(a.cameraKey).toBe(b.cameraKey);
    expect(c.cameraKey).not.toBe(a.cameraKey);
  });

  it('маршрут неизвестен — сцена без маршрута, камера на завод', () => {
    const scene = buildTripScene({ ...input({ id: 'v', status: 'booked' }), track: null });
    expect(scene.route).toBeNull();
    expect(scene.camera).toBe('plant');
  });
});

describe('плашка статуса в пути', () => {
  const eta = (at: number | null, pLate: number | null = 0.1) => ({ at, pLate });
  const slotEnd = DEMO_NOW + 30 * MINUTE;

  it('успевает — время приезда и «успеваете»', () => {
    expect(roadPill(eta(DEMO_NOW + 20 * MINUTE), slotEnd, 0.8)).toEqual({ kind: 'arrive', at: DEMO_NOW + 20 * MINUTE, verdict: 'on_time' });
  });

  it('высокий риск, но ещё в окне — «можете не успеть»', () => {
    expect(roadPill(eta(DEMO_NOW + 25 * MINUTE, 0.9), slotEnd, 0.8)).toMatchObject({ kind: 'arrive', verdict: 'late_risk' });
  });

  it('прогноз позже конца окна — «опаздываете ≈ N мин», с шагом 5 мин', () => {
    expect(roadPill(eta(slotEnd + 12 * MINUTE), slotEnd, 0.8)).toEqual({ kind: 'late', minutes: 15 });
    expect(roadPill(eta(slotEnd + 1 * MINUTE), slotEnd, 0.8)).toEqual({ kind: 'late', minutes: 5 });
  });

  it('прогноза нет — «в пути» без цифр', () => {
    expect(roadPill(eta(null), slotEnd, 0.8)).toEqual({ kind: 'unknown' });
  });

  it('осталось ехать — км с одним знаком и минуты, не меньше минуты', () => {
    expect(roadLeft({ at: DEMO_NOW + 31 * MINUTE + 20_000, distanceKm: 38.14 }, DEMO_NOW)).toEqual({ km: 38.1, minutes: 31 });
    expect(roadLeft({ at: DEMO_NOW + 10_000, distanceKm: 0.02 }, DEMO_NOW)).toEqual({ km: 0, minutes: 1 });
  });
});
