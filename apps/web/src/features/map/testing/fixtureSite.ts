/**
 * Маленькая площадка для юнит-тестов ГИС-модуля: та же структура, что у генплана сервера
 * (съезд → стоянка → полосы КПП → весы → место разгрузки, выезд отдельной полосой),
 * но в десятки раз меньше. Координаты задаются в метрах: u — на восток, v — на север.
 */
import type { SiteDTO, SiteSpot } from '@tz/shared';
import type { LonLat } from '../geo/geodesy';

const ORIGIN = { lat: 49.49, lon: 73.29 };
const M_PER_DEG_LAT = 111_220;
const M_PER_DEG_LON = M_PER_DEG_LAT * Math.cos((ORIGIN.lat * Math.PI) / 180);

export function ll(u: number, v: number): LonLat {
  return [ORIGIN.lon + u / M_PER_DEG_LON, ORIGIN.lat + v / M_PER_DEG_LAT];
}

const spot = (u: number, v: number, headingDeg: number): SiteSpot => ({ at: ll(u, v), headingDeg });

const NODES: Record<string, [number, number]> = {
  junction: [0, 0],
  park_entry: [100, 0],
  park_exit: [180, 0],
  park_a_w: [100, 30],
  park_a_1: [110, 30],
  park_a_2: [120, 30],
  park_a_3: [130, 30],
  park_a_e: [180, 30],
  split: [200, 0],
  booked_start: [220, 6],
  gate_booked: [260, 6],
  walk_start: [220, 2],
  gate_walk_in: [260, 2],
  inside: [290, 5],
  exit_start: [220, -6],
  gate_exit: [260, -6],
  exit_inside: [290, -6],
  wb1_w: [320, 5],
  wb1_c: [335, 5],
  wb1_e: [350, 5],
  east: [380, 5],
  road_bay: [500, 5],
  bay: [500, 20],
  hold: [300, 40],
};

const EDGES: [string, string][] = [
  ['junction', 'park_entry'],
  ['park_entry', 'park_exit'],
  ['park_exit', 'split'],
  ['park_entry', 'park_a_w'],
  ['park_a_w', 'park_a_1'],
  ['park_a_1', 'park_a_2'],
  ['park_a_2', 'park_a_3'],
  ['park_a_3', 'park_a_e'],
  ['park_a_e', 'park_exit'],
  ['split', 'booked_start'],
  ['booked_start', 'gate_booked'],
  ['gate_booked', 'inside'],
  ['split', 'walk_start'],
  ['walk_start', 'gate_walk_in'],
  ['gate_walk_in', 'inside'],
  ['exit_inside', 'gate_exit'],
  ['gate_exit', 'exit_start'],
  ['exit_start', 'split'],
  ['inside', 'wb1_w'],
  ['wb1_w', 'wb1_c'],
  ['wb1_c', 'wb1_e'],
  ['wb1_e', 'east'],
  ['wb1_w', 'exit_inside'],
  ['east', 'road_bay'],
  ['road_bay', 'bay'],
  ['inside', 'hold'],
];

export const FIXTURE_SITE: SiteDTO = {
  name: { ru: 'Тест', kk: 'Тест', en: 'Test' },
  center: ll(250, 0),
  bounds: [ll(-50, -50), ll(550, 80)],
  gate: ll(260, 0),
  junction: ll(0, 0),
  arrivalRadiusM: 1500,
  features: [],
  graph: {
    nodes: Object.entries(NODES).map(([id, [u, v]]) => ({ id, at: ll(u, v) })),
    edges: EDGES,
  },
  slots: {
    parking: [
      { id: 'stall_1', ...spot(110, 45, 0), node: 'park_a_1' },
      { id: 'stall_2', ...spot(120, 45, 0), node: 'park_a_2' },
      { id: 'stall_3', ...spot(130, 45, 0), node: 'park_a_3' },
    ],
    gateQueue: {
      booked: [spot(252, 6, 90), spot(232, 6, 90), spot(212, 4, 90)],
      walk_in: [spot(252, 2, 90), spot(232, 2, 90)],
    },
    gateNodes: { booked: 'gate_booked', walk_in: 'gate_walk_in', exit: 'gate_exit' },
    scales: {
      wb1: { platform: spot(335, 5, 90), queue: [spot(312, 5, 90), spot(300, 5, 90)], westNode: 'wb1_w', eastNode: 'wb1_e' },
    },
    bays: { u_test: { spot: spot(500, 20, 0), queue: [spot(470, 5, 90), spot(450, 5, 90)], node: 'bay' } },
    hold: { spots: [spot(295, 38, 0), spot(305, 38, 0)], node: 'hold' },
    exitPath: ['exit_inside', 'gate_exit', 'exit_start', 'split', 'park_exit', 'park_entry', 'junction'],
    junctionNode: 'junction',
    parkingEntryNode: 'park_entry',
    parkingExitNode: 'park_exit',
  },
  source: 'test',
};
