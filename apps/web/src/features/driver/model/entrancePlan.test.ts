import type { GateLane, LonLat, SiteDTO, SiteFeature } from '@tz/shared';
import { describe, expect, it } from 'vitest';
import {
  arrowHead,
  buildEntrancePlan,
  intersectBox,
  lanePosition,
  niceScaleBar,
  planProjection,
} from './entrancePlan';

/**
 * Маленький генплан в локальных метрах, как в seed/site/layout.ts: u — вдоль подъездной дороги
 * (азимут 67,5°), v — влево от неё. Проверяем, что план водителя повёрнут «как едет».
 */
const ORIGIN = { lat: 49.48763, lon: 73.29127 };
const BEARING = 67.5 * (Math.PI / 180);
const M_LAT = 111_210;
const M_LON = 72_400;

function ll(u: number, v: number): LonLat {
  const east = u * Math.sin(BEARING) + v * Math.sin(BEARING - Math.PI / 2);
  const north = u * Math.cos(BEARING) + v * Math.cos(BEARING - Math.PI / 2);
  return [ORIGIN.lon + east / M_LON, ORIGIN.lat + north / M_LAT];
}

function feature(
  id: string,
  kind: SiteFeature['properties']['kind'],
  geometry: SiteFeature['geometry'],
  lane: GateLane | null = null,
): SiteFeature {
  return {
    type: 'Feature',
    id,
    geometry,
    properties: { kind, name: null, heightM: null, widthM: null, pointId: null, materialId: null, lane },
  };
}

const rect = (u0: number, u1: number, v0: number, v1: number): SiteFeature['geometry'] => ({
  type: 'Polygon',
  coordinates: [[ll(u0, v0), ll(u1, v0), ll(u1, v1), ll(u0, v1), ll(u0, v0)]],
});
const line = (...pts: [number, number][]): SiteFeature['geometry'] => ({
  type: 'LineString',
  coordinates: pts.map(([u, v]) => ll(u, v)),
});

const LANE_V: Record<GateLane, number> = { booked: 11, walk_in: 4, exit: -6 };

const site: SiteDTO = {
  name: { ru: 'Завод', kk: 'Зауыт', en: 'Plant' },
  center: ll(900, 0),
  bounds: [ll(0, -400), ll(1500, 400)],
  gate: ll(556, 0),
  junction: ll(0, 0),
  arrivalRadiusM: 1500,
  features: [
    feature('access_road', 'access_road', line([0, 0], [496, 0])),
    feature('parking', 'parking', rect(252, 492, 22, 130)),
    feature('rest_house', 'building', rect(262, 302, 140, 162)),
    feature('far_building', 'building', rect(1000, 1050, 100, 150)),
    feature('gatehouse', 'gatehouse', rect(538, 552, -24, -12)),
    ...(['booked', 'walk_in', 'exit'] as const).flatMap((lane) => [
      feature(`lane_${lane}`, 'lane', line([496, 0], [516, LANE_V[lane]], [586, LANE_V[lane]]), lane),
      feature(
        `barrier_${lane}`,
        'barrier',
        line([556, LANE_V[lane] - 1.75], [556, LANE_V[lane] + 1.75]),
        lane,
      ),
    ]),
    feature('stall_1', 'stall', rect(264, 268, 44, 64)),
  ],
  graph: { nodes: [{ id: 'park_exit_road', at: ll(478, 0) }], edges: [] },
  slots: {
    parking: [],
    gateQueue: { booked: [], walk_in: [] },
    gateNodes: { booked: 'gate_booked', walk_in: 'gate_walk_in', exit: 'gate_exit' },
    scales: {},
    bays: {},
    hold: { spots: [], node: 'hold' },
    exitPath: [],
    junctionNode: 'junction',
    parkingEntryNode: 'park_entry_road',
    parkingExitNode: 'park_exit_road',
  },
  source: 'тест',
};

describe('planProjection', () => {
  const project = planProjection(site);

  it('ворота — начало координат, дорога от трассы идёт слева направо', () => {
    const gate = project(site.gate);
    expect(gate.x).toBeCloseTo(0, 3);
    expect(gate.y).toBeCloseTo(0, 3);
    const junction = project(site.junction);
    expect(junction.x).toBeCloseTo(-556, 0);
    expect(Math.abs(junction.y)).toBeLessThan(1);
  });

  it('левая сторона по ходу движения — вверху плана (y < 0), метры сохраняются', () => {
    const p = project(ll(556, 30));
    expect(p.y).toBeCloseTo(-30, 0);
    expect(p.x).toBeCloseTo(0, 0);
  });
});

describe('buildEntrancePlan', () => {
  it('стоянка: в кадре стоянка, ворота и пункт отдыха рядом; дальние здания — нет', () => {
    const plan = buildEntrancePlan(site, 'parking');
    const { view } = plan;
    expect(plan.parking).not.toBeNull();
    expect(plan.stalls).toHaveLength(1);
    expect(plan.buildings.map((b) => b.id)).toEqual(['rest_house']);
    expect(view.x).toBeLessThan(252 - 556);
    expect(view.x + view.w).toBeGreaterThan(586 - 556);
    // Стоянка слева от дороги — над ней на плане.
    expect(plan.parking?.center.y).toBeLessThan(0);
  });

  it('ворота: полоса «По записи» — моя и крайняя левая, маршрут от выезда со стоянки за шлагбаум', () => {
    const plan = buildEntrancePlan(site, 'gate');
    const mine = plan.lanes.find((l) => l.mine);
    expect(mine?.lane).toBe('booked');
    expect(mine?.order).toBe(0);
    expect(plan.lanes.find((l) => l.lane === 'exit')?.order).toBe(2);
    expect(plan.route[0]?.x).toBeCloseTo(478 - 556, 0);
    expect(plan.route.at(-1)?.x).toBeGreaterThan(0);
    expect(plan.stalls).toHaveLength(0);
    // Кадр ворот уже кадра стоянки.
    expect(plan.view.w).toBeLessThan(buildEntrancePlan(site, 'parking').view.w);
  });
});

describe('lanePosition', () => {
  const lanes = (mineAt: number, count: number) =>
    Array.from({ length: count }, (_, order) => ({ order, mine: order === mineAt }));

  it('словами: крайняя левая, крайняя правая, средняя, N-я слева', () => {
    expect(lanePosition(lanes(0, 3))).toEqual({ kind: 'leftmost' });
    expect(lanePosition(lanes(2, 3))).toEqual({ kind: 'rightmost' });
    expect(lanePosition(lanes(1, 3))).toEqual({ kind: 'middle' });
    expect(lanePosition(lanes(1, 4))).toEqual({ kind: 'nth', n: 2 });
  });

  it('одна полоса или своей нет — не о чем говорить', () => {
    expect(lanePosition(lanes(0, 1))).toBeNull();
    expect(lanePosition(lanes(-1, 3))).toBeNull();
  });
});

describe('геометрия подписей и стрелок', () => {
  it('видимая часть стоянки — пересечение рамок; без пересечения — null', () => {
    const view = { x: 0, y: 0, w: 10, h: 10 };
    expect(intersectBox({ x: 5, y: -5, w: 10, h: 10 }, view)).toEqual({ x: 5, y: 0, w: 5, h: 5 });
    expect(intersectBox({ x: 20, y: 20, w: 1, h: 1 }, view)).toBeNull();
  });

  it('наконечник стрелки смотрит по последнему отрезку', () => {
    const [tip, left, right] = arrowHead(
      [
        { x: 0, y: 0 },
        { x: 10, y: 0 },
      ],
      2,
    );
    expect(tip).toEqual({ x: 10, y: 0 });
    expect(left?.x).toBeCloseTo(8);
    expect(right?.x).toBeCloseTo(8);
    expect(arrowHead([{ x: 0, y: 0 }], 2)).toEqual([]);
  });
});

describe('niceScaleBar', () => {
  it('круглая длина около пятой части ширины', () => {
    expect(niceScaleBar(400)).toBe(50);
    expect(niceScaleBar(130)).toBe(25);
    expect(niceScaleBar(12)).toBe(5);
  });
});
