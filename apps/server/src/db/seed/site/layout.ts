/**
 * Генплан демо-завода → ГИС-слой (SiteDTO).
 *
 * Площадка вымышленная: пустая степь у трассы KAZ01 (Караганда — Балхаш), ≈32 км южнее Караганды;
 * по данным OpenStreetMap в радиусе 2,5 км нет застройки. Всё задаётся в метрах в локальной системе
 * площадки — так генплан правится по исполнительной съёмке, а не по градусам:
 *   начало (0, 0) — съезд с трассы на подъездную дорогу;
 *   ось u — вдоль подъездной дороги, вглубь площадки (азимут 67,5°, перпендикулярно трассе);
 *   ось v — влево от неё (азимут 337,5°, к северо-северо-западу).
 * Размеры — как у цементного завода ~1,5 млн т/год: территория ≈ 950 × 660 м, весы 18 × 3,4 м,
 * машино-место 4 × 20 м, полосы КПП 3,5 м.
 *
 * Весовой узел: за шлагбаумами — асфальтированная площадка, от неё две полосы весов (по полосе
 * на платформу, весы проезжаются в обе стороны: на первое взвешивание — с запада, на второе —
 * с востока, от мест разгрузки). Операторская весов стоит на островке между полосами, обе полосы
 * за весами сходятся в дорогу к кольцу. Ни одно здание не стоит на дороге или на пути машин
 * (проверяет test/db/site-geometry.test.ts).
 */
import type { GateLane, I18nText, LonLat, SiteDTO, SiteFeature, SiteFeatureKind, SiteSpot } from '@tz/shared';

/** Название демо-завода: обычное, без «(демо)» — его видят водитель на карте и жюри на отчёте. */
export const DEMO_PLANT_NAME = { ru: 'Цементный завод', kk: 'Цемент зауыты', en: 'Cement plant' } as const;

/** Съезд с трассы KAZ01 к заводу (OSRM / OpenStreetMap), WGS 84. */
export const SITE_JUNCTION = { lat: 49.48763, lon: 73.29127 } as const;
/** Азимут оси u (подъездной дороги), градусы. */
const AXIS_BEARING_DEG = 67.5;
/** Радиус зоны прибытия вокруг КПП: машина в нём считается приехавшей к заводу. */
export const ARRIVAL_RADIUS_M = 1500;

const DEG = Math.PI / 180;
const LAT0 = SITE_JUNCTION.lat * DEG;
/** Метров в градусе широты/долготы на широте площадки (эллипсоид WGS 84, ряд до 4-го порядка). */
const M_PER_DEG_LAT = 111132.954 - 559.822 * Math.cos(2 * LAT0) + 1.175 * Math.cos(4 * LAT0);
const M_PER_DEG_LON = 111412.84 * Math.cos(LAT0) - 93.5 * Math.cos(3 * LAT0);
const U_DIR = { e: Math.sin(AXIS_BEARING_DEG * DEG), n: Math.cos(AXIS_BEARING_DEG * DEG) };
const V_DIR = { e: Math.sin((AXIS_BEARING_DEG - 90) * DEG), n: Math.cos((AXIS_BEARING_DEG - 90) * DEG) };

const round7 = (x: number) => Math.round(x * 1e7) / 1e7;

/** Локальные метры (u, v) → [долгота, широта]. */
export function toLonLat(u: number, v: number): LonLat {
  const east = u * U_DIR.e + v * V_DIR.e;
  const north = u * U_DIR.n + v * V_DIR.n;
  return [round7(SITE_JUNCTION.lon + east / M_PER_DEG_LON), round7(SITE_JUNCTION.lat + north / M_PER_DEG_LAT)];
}

/** [долгота, широта] → локальные метры (u, v) площадки (обратное к toLonLat, точность ~1 см). */
export function toLocalMeters([lon, lat]: LonLat): [number, number] {
  const east = (lon - SITE_JUNCTION.lon) * M_PER_DEG_LON;
  const north = (lat - SITE_JUNCTION.lat) * M_PER_DEG_LAT;
  return [east * U_DIR.e + north * U_DIR.n, east * V_DIR.e + north * V_DIR.n];
}

/** Курс машины, едущей вдоль оси площадки: '+u' — вглубь, '-u' — к трассе, '+v'/'-v' — поперёк. */
type LocalHeading = '+u' | '-u' | '+v' | '-v';
const HEADING_DEG: Record<LocalHeading, number> = {
  '+u': AXIS_BEARING_DEG,
  '-u': AXIS_BEARING_DEG + 180,
  '+v': (AXIS_BEARING_DEG + 270) % 360,
  '-v': AXIS_BEARING_DEG + 90,
};

const spot = (u: number, v: number, heading: LocalHeading): SiteSpot => ({ at: toLonLat(u, v), headingDeg: HEADING_DEG[heading] });

// ───────────────────────────── Геометрия ─────────────────────────────

function rect(u0: number, u1: number, v0: number, v1: number): LonLat[][] {
  return [[toLonLat(u0, v0), toLonLat(u1, v0), toLonLat(u1, v1), toLonLat(u0, v1), toLonLat(u0, v0)]];
}

function circle(u: number, v: number, r: number, segments = 32): LonLat[][] {
  const ring: LonLat[] = [];
  for (let i = 0; i <= segments; i++) {
    const a = (2 * Math.PI * i) / segments;
    ring.push(toLonLat(u + r * Math.cos(a), v + r * Math.sin(a)));
  }
  return [ring];
}

const path = (...points: (readonly [number, number])[]): LonLat[] => points.map(([u, v]) => toLonLat(u, v));

// ───────────────────────────── Объекты ─────────────────────────────

const t = (ru: string, kk: string, en: string): I18nText => ({ ru, kk, en });

interface FeatureOptions {
  name?: I18nText | null;
  heightM?: number | null;
  widthM?: number | null;
  pointId?: string | null;
  materialId?: string | null;
  lane?: GateLane | null;
}

function feature(id: string, kind: SiteFeatureKind, geometry: SiteFeature['geometry'], o: FeatureOptions = {}): SiteFeature {
  return {
    type: 'Feature',
    id,
    geometry,
    properties: {
      kind,
      name: o.name ?? null,
      heightM: o.heightM ?? null,
      widthM: o.widthM ?? null,
      pointId: o.pointId ?? null,
      materialId: o.materialId ?? null,
      lane: o.lane ?? null,
    },
  };
}
const polygon = (coordinates: LonLat[][]) => ({ type: 'Polygon' as const, coordinates });
const line = (coordinates: LonLat[]) => ({ type: 'LineString' as const, coordinates });
const point = (coordinates: LonLat) => ({ type: 'Point' as const, coordinates });

/** Ограждение и функциональные зоны. */
const FENCE = { u0: 556, u1: 1500, v0: -330, v1: 330 } as const;

/** Полосы КПП (центры по v) и линия шлагбаумов. */
const GATE_U = 556;
const LANE_V: Record<GateLane, number> = { booked: 11, walk_in: 4, exit: -6 };
const LANE_SPLIT_U = 496;

/** Весы: центры платформ. */
const SCALES = { wb1: { u: 640, v: 15 }, wb2: { u: 640, v: -5 } } as const;
const SCALE_HALF_LEN = 9;
const SCALE_HALF_WIDTH = 1.7;
/**
 * Весовой узел: асфальтированная площадка за шлагбаумами (на ней машины выбирают полосу и ждут
 * своей очереди), полосы весов от площадки до слияния за весами (ширина полосы 4,5 м — платформа
 * 3,4 м и отбойники), слияние — в дорогу к кольцу. Между полосами — островок с операторской.
 */
const SCALE_YARD = { u0: GATE_U + 28, u1: 612, v: 5.5, widthM: 31 } as const;
const SCALE_LANE = { u0: SCALE_YARD.u1 - 2, u1: 662, widthM: 4.5 } as const;
const SCALES_MERGE_U = 672;

/** Дороги внутри площадки (осевые линии). */
const ROAD = { west: 700, east: 1460, north: 255, south: -215, main: 5 } as const;

/** Места разгрузки (на север от северной дороги) и погрузки (на север от южной дороги): центр по u. */
const BAYS = {
  u_limestone: { u: 790, side: 'north' },
  u_clay: { u: 940, side: 'north' },
  u_coal: { u: 1125, side: 'north' },
  u_gypsum: { u: 1285, side: 'north' },
  u_iron: { u: 1400, side: 'north' },
  l_bulk: { u: 1055, side: 'south' },
  l_bag: { u: 1300, side: 'south' },
} as const;
type BayId = keyof typeof BAYS;
const BAY_OFFSET = 13; // от оси дороги до центра места, м

const bayV = (id: BayId) => (BAYS[id].side === 'north' ? ROAD.north + BAY_OFFSET : ROAD.south + BAY_OFFSET);

/** Буферная стоянка: 3 ряда по 20 мест, проезды по v = 35 и v = 95. */
const PARKING = { u0: 252, u1: 492, v0: 22, v1: 130, firstStallU: 266.5, stallStepU: 10.5, aisleA: 35, aisleB: 95 } as const;
const STALL_ROWS = [
  { v: 54, aisle: 'A', heading: '+v' },
  { v: 76, aisle: 'B', heading: '-v' },
  { v: 114, aisle: 'B', heading: '+v' },
] as const;

function buildFeatures(): SiteFeature[] {
  const f: SiteFeature[] = [];

  f.push(
    feature('fence', 'fence', polygon(rect(FENCE.u0, FENCE.u1, FENCE.v0, FENCE.v1)), {
      name: t('Территория завода', 'Зауыт аумағы', 'Plant site'),
    }),
    feature('zone_raw', 'zone', polygon(rect(740, 1460, 262, 326)), {
      name: t('Склад сырья', 'Шикізат қоймасы', 'Raw materials yard'),
    }),
    feature('zone_production', 'zone', polygon(rect(740, 1460, 25, 240)), {
      name: t('Производство', 'Өндіріс', 'Production'),
    }),
    feature('zone_dispatch', 'zone', polygon(rect(980, 1400, -200, -110)), {
      name: t('Отгрузка цемента', 'Цемент тиеу', 'Cement dispatch'),
    }),
  );

  // Подъездная дорога и полосы КПП
  f.push(
    feature('access_road', 'access_road', line(path([0, 0], [LANE_SPLIT_U, 0])), {
      name: t('Подъездная дорога', 'Кіреберіс жол', 'Access road'),
      widthM: 10,
    }),
  );
  const laneNames: Record<GateLane, I18nText> = {
    booked: t('По записи', 'Жазылу бойынша', 'Booked'),
    walk_in: t('Без записи', 'Жазылусыз', 'Walk-in'),
    exit: t('Выезд', 'Шығу', 'Exit'),
  };
  for (const lane of ['booked', 'walk_in', 'exit'] as const) {
    const v = LANE_V[lane];
    f.push(
      feature(`lane_${lane}`, 'lane', line(path([LANE_SPLIT_U, 0], [LANE_SPLIT_U + 20, v], [GATE_U + 30, v])), {
        name: laneNames[lane],
        widthM: 3.5,
        lane,
        pointId: 'gate1',
      }),
      feature(`barrier_${lane}`, 'barrier', line(path([GATE_U, v - 1.75], [GATE_U, v + 1.75])), {
        lane,
        pointId: 'gate1',
      }),
    );
  }
  f.push(
    feature('gatehouse', 'gatehouse', polygon(rect(538, 552, -24, -12)), {
      name: t('КПП №1', '№1 өткізу пункті', 'Gate 1'),
      heightM: 4,
      pointId: 'gate1',
    }),
    feature('camera_gate1', 'camera', point(toLonLat(546, 17)), {
      name: t('Камера номеров', 'Нөмір камерасы', 'Plate camera'),
      pointId: 'gate1',
    }),
    feature('geofence', 'geofence', polygon(circle(GATE_U, 0, ARRIVAL_RADIUS_M, 72)), {
      name: t('Зона прибытия · 1,5 км', 'Келу аймағы · 1,5 км', 'Arrival zone · 1.5 km'),
    }),
  );

  // Буферная стоянка и пункт отдыха
  f.push(
    feature('parking', 'parking', polygon(rect(PARKING.u0, PARKING.u1, PARKING.v0, PARKING.v1)), {
      name: t('Буферная стоянка · 60 мест', 'Буферлік тұрақ · 60 орын', 'Truck holding area · 60 bays'),
      pointId: 'parking',
    }),
    feature('rest_house', 'building', polygon(rect(262, 302, 140, 162)), {
      name: t('Пункт отдыха водителей', 'Жүргізушілер демалыс пункті', 'Driver rest point'),
      heightM: 5,
    }),
  );
  for (const [rowIdx, row] of STALL_ROWS.entries()) {
    for (let i = 0; i < 20; i++) {
      const u = PARKING.firstStallU + i * PARKING.stallStepU;
      f.push(feature(`stall_${rowIdx * 20 + i + 1}`, 'stall', polygon(rect(u - 2, u + 2, row.v - 10, row.v + 10))));
    }
  }

  // Весы, весовая, площадка проверки
  for (const [id, s] of Object.entries(SCALES)) {
    f.push(
      feature(id, 'weighbridge', polygon(rect(s.u - SCALE_HALF_LEN, s.u + SCALE_HALF_LEN, s.v - SCALE_HALF_WIDTH, s.v + SCALE_HALF_WIDTH)), {
        name: id === 'wb1' ? t('Весы №1', '№1 таразы', 'Weighbridge 1') : t('Весы №2', '№2 таразы', 'Weighbridge 2'),
        pointId: id,
      }),
    );
  }
  f.push(
    feature('scale_house', 'building', polygon(rect(634, 646, 3, 8)), {
      name: t('Операторская весов', 'Таразы операторы', 'Weighbridge office'),
      heightM: 4,
    }),
    feature('hold_area', 'hold_area', polygon(rect(596, 656, 62, 112)), {
      name: t('Площадка проверки', 'Тексеру алаңы', 'Inspection area'),
    }),
    feature('admin', 'building', polygon(rect(596, 662, -125, -80)), {
      name: t('Заводоуправление', 'Зауыт басқармасы', 'Administration'),
      heightM: 14,
    }),
  );

  // Весовой узел: площадка за КПП, полосы весов с островком операторской между ними
  f.push(
    feature('road_scale_yard', 'road', line(path([SCALE_YARD.u0, SCALE_YARD.v], [SCALE_YARD.u1, SCALE_YARD.v])), {
      widthM: SCALE_YARD.widthM,
    }),
  );
  for (const [id, s] of Object.entries(SCALES)) {
    f.push(
      feature(
        `road_${id}`,
        'road',
        line(path([SCALE_LANE.u0, s.v], [SCALE_LANE.u1, s.v], [SCALES_MERGE_U, ROAD.main])),
        { widthM: SCALE_LANE.widthM },
      ),
    );
  }

  // Внутренние дороги
  const roads: [string, LonLat[]][] = [
    ['road_main', path([SCALES_MERGE_U, ROAD.main], [ROAD.west, ROAD.main])],
    ['road_west', path([ROAD.west, ROAD.south], [ROAD.west, ROAD.north])],
    ['road_north', path([ROAD.west, ROAD.north], [ROAD.east, ROAD.north])],
    ['road_south', path([ROAD.west, ROAD.south], [ROAD.east, ROAD.south])],
    ['road_east', path([ROAD.east, ROAD.south], [ROAD.east, ROAD.north])],
    ['road_central', path([ROAD.west, ROAD.main], [ROAD.east, ROAD.main])],
  ];
  for (const [id, coords] of roads) f.push(feature(id, 'road', line(coords), { widthM: 8 }));

  // Склад сырья: места разгрузки и хранилища
  const store = (id: string, kind: SiteFeatureKind, ring: LonLat[][], name: I18nText, materialId: string, heightM: number | null = null) =>
    f.push(feature(id, kind, polygon(ring), { name, materialId, heightM }));
  store('hopper_limestone', 'building', rect(772, 808, 279, 302), t('Приёмный бункер известняка', 'Әктас қабылдау бункері', 'Limestone hopper'), 'limestone', 14);
  store('stock_clay', 'stockpile', rect(880, 1000, 279, 320), t('Глинозапасник', 'Саз қоймасы', 'Clay store'), 'clay');
  store('stock_coal', 'stockpile', rect(1060, 1190, 279, 320), t('Угольный склад', 'Көмір қоймасы', 'Coal yard'), 'coal');
  store('shed_gypsum', 'building', rect(1250, 1320, 280, 316), t('Склад гипса', 'Гипс қоймасы', 'Gypsum store'), 'gypsum', 15);
  store('stock_iron', 'stockpile', rect(1360, 1440, 279, 316), t('Площадка добавок', 'Қоспалар алаңы', 'Additives yard'), 'iron');

  // Производство (3D по высоте)
  const plant = (id: string, kind: SiteFeatureKind, ring: LonLat[][], name: I18nText | null, heightM: number) =>
    f.push(feature(id, kind, polygon(ring), { name, heightM }));
  plant('prehomo_store', 'building', rect(760, 900, 175, 228), t('Склад усреднения сырья', 'Шикізатты орташалау қоймасы', 'Pre-blending store'), 22);
  plant('raw_mill', 'building', rect(920, 970, 160, 210), t('Сырьевая мельница', 'Шикізат диірмені', 'Raw mill'), 32);
  plant('preheater', 'building', rect(1000, 1024, 150, 176), t('Циклонный теплообменник', 'Циклонды жылуалмастырғыш', 'Preheater tower'), 95);
  plant('kiln', 'building', rect(1024, 1180, 158, 168), t('Вращающаяся печь', 'Айналмалы пеш', 'Rotary kiln'), 8);
  plant('cooler', 'building', rect(1180, 1210, 152, 174), t('Холодильник клинкера', 'Клинкер салқындатқышы', 'Clinker cooler'), 18);
  plant('clinker_dome', 'silo', circle(1265, 165, 30), t('Склад клинкера', 'Клинкер қоймасы', 'Clinker store'), 40);
  plant('stack', 'stack', circle(1035, 130, 3.5, 16), null, 110);
  plant('coal_mill', 'building', rect(960, 995, 88, 120), t('Угольная мельница', 'Көмір диірмені', 'Coal mill'), 28);
  plant('cement_mill', 'building', rect(1300, 1390, 88, 140), t('Цементная мельница', 'Цемент диірмені', 'Cement mill'), 30);
  plant('substation', 'building', rect(760, 800, 80, 110), t('Подстанция', 'Қосалқы станция', 'Substation'), 6);
  plant('control_lab', 'building', rect(760, 822, 30, 60), t('ЦПУ и лаборатория', 'Басқару пульті және зертхана', 'Control room & lab'), 10);
  plant('workshop', 'building', rect(1380, 1440, 25, 62), t('Ремонтный цех', 'Жөндеу цехы', 'Workshop'), 12);

  // Конвейеры от склада сырья к производству
  f.push(
    feature('conveyor_limestone', 'conveyor', line(path([790, 279], [790, 228]))),
    feature('conveyor_raw', 'conveyor', line(path([900, 200], [920, 190]))),
    feature('conveyor_clinker', 'conveyor', line(path([1210, 163], [1235, 165]))),
    feature('conveyor_cement', 'conveyor', line(path([1345, 88], [1345, -60], [1055, -60], [1055, -125]))),
  );

  // Отгрузка цемента
  const silos = [1010, 1040, 1070, 1100];
  silos.forEach((u, i) =>
    f.push(
      feature(`silo_${i + 1}`, 'silo', polygon(circle(u, -150, 12)), {
        name: i === 0 ? t('Силосы цемента', 'Цемент силостары', 'Cement silos') : null,
        heightM: 42,
        materialId: 'cement_bulk',
      }),
    ),
  );
  f.push(
    feature('packing', 'building', polygon(rect(1150, 1220, -175, -122)), {
      name: t('Упаковочный цех', 'Қаптау цехы', 'Packing plant'),
      heightM: 22,
      materialId: 'cement_bag',
    }),
    feature('bag_store', 'building', polygon(rect(1240, 1360, -182, -118)), {
      name: t('Склад тарированного цемента', 'Қапталған цемент қоймасы', 'Bagged cement store'),
      heightM: 12,
      materialId: 'cement_bag',
    }),
    feature('rail', 'rail', line(path([FENCE.u0, -305], [FENCE.u1, -305])), {
      name: t('Ж/д тупик', 'Т/ж тұйығы', 'Rail siding'),
    }),
  );

  // Места разгрузки/погрузки
  const bayNames: Record<BayId, I18nText> = {
    u_limestone: t('Разгрузка известняка', 'Әктас түсіру', 'Limestone unloading'),
    u_clay: t('Разгрузка глины', 'Саз түсіру', 'Clay unloading'),
    u_coal: t('Разгрузка угля', 'Көмір түсіру', 'Coal unloading'),
    u_gypsum: t('Разгрузка гипса', 'Гипс түсіру', 'Gypsum unloading'),
    u_iron: t('Разгрузка добавок', 'Қоспа түсіру', 'Additive unloading'),
    l_bulk: t('Налив цемента', 'Цемент құю', 'Bulk loading'),
    l_bag: t('Погрузка мешков', 'Қап тиеу', 'Bag loading'),
  };
  for (const id of Object.keys(BAYS) as BayId[]) {
    const { u } = BAYS[id];
    const v = bayV(id);
    f.push(feature(`bay_${id}`, 'bay', polygon(rect(u - 11, u + 11, v - 5, v + 5)), { name: bayNames[id], pointId: id }));
  }
  return f;
}

// ───────────────────────────── Граф проездов ─────────────────────────────

interface GraphBuilder {
  nodes: Map<string, LonLat>;
  edges: [string, string][];
}

function buildGraph(): { graph: SiteDTO['graph']; slots: SiteDTO['slots'] } {
  const g: GraphBuilder = { nodes: new Map(), edges: [] };
  const node = (id: string, u: number, v: number) => {
    g.nodes.set(id, toLonLat(u, v));
    return id;
  };
  const edge = (...ids: string[]) => {
    for (let i = 1; i < ids.length; i++) g.edges.push([ids[i - 1]!, ids[i]!]);
  };

  // Подъезд и стоянка
  node('junction', 0, 0);
  node('park_entry_road', PARKING.u0 + 10, 0);
  node('park_exit_road', PARKING.u1 - 14, 0);
  node('lane_split', LANE_SPLIT_U, 0);
  edge('junction', 'park_entry_road', 'park_exit_road', 'lane_split');
  node('park_a_w', PARKING.u0 + 10, PARKING.aisleA);
  node('park_a_e', PARKING.u1 - 14, PARKING.aisleA);
  node('park_b_w', PARKING.u0 + 10, PARKING.aisleB);
  node('park_b_e', PARKING.u1 - 14, PARKING.aisleB);
  edge('park_entry_road', 'park_a_w', 'park_b_w');
  edge('park_exit_road', 'park_a_e', 'park_b_e');

  const parking: SiteDTO['slots']['parking'] = [];
  let prevA = 'park_a_w';
  let prevB = 'park_b_w';
  const aisleNodes: { A: string[]; B: string[] } = { A: [], B: [] };
  for (let i = 0; i < 20; i++) {
    const u = PARKING.firstStallU + i * PARKING.stallStepU;
    aisleNodes.A.push(node(`park_a_${i + 1}`, u, PARKING.aisleA));
    aisleNodes.B.push(node(`park_b_${i + 1}`, u, PARKING.aisleB));
    edge(prevA, `park_a_${i + 1}`);
    edge(prevB, `park_b_${i + 1}`);
    prevA = `park_a_${i + 1}`;
    prevB = `park_b_${i + 1}`;
  }
  edge(prevA, 'park_a_e');
  edge(prevB, 'park_b_e');
  STALL_ROWS.forEach((row, rowIdx) => {
    for (let i = 0; i < 20; i++) {
      const u = PARKING.firstStallU + i * PARKING.stallStepU;
      parking.push({
        id: `stall_${rowIdx * 20 + i + 1}`,
        ...spot(u, row.v, row.heading),
        node: row.aisle === 'A' ? aisleNodes.A[i]! : aisleNodes.B[i]!,
      });
    }
  });

  // КПП: полосы въезда и выезда
  const laneStart = (lane: GateLane) => node(`lane_${lane}_start`, LANE_SPLIT_U + 20, LANE_V[lane]);
  const gateNode = (lane: GateLane) => node(`gate_${lane}`, GATE_U, LANE_V[lane]);
  for (const lane of ['booked', 'walk_in'] as const) edge('lane_split', laneStart(lane), gateNode(lane));
  node('inside_gate', GATE_U + 34, 9);
  edge('gate_booked', 'inside_gate');
  edge('gate_walk_in', 'inside_gate');
  edge(laneStart('exit'), 'lane_split');
  node('exit_inside', GATE_U + 34, LANE_V.exit);
  edge('exit_inside', gateNode('exit'), 'lane_exit_start');

  // Весы: въезд с запада, съезд на восток. Полосу машина выбирает на площадке за КПП (там же —
  // съезд к выезду после второго взвешивания), дальше едет по своей полосе мимо островка.
  const scales: SiteDTO['slots']['scales'] = {};
  for (const [id, s] of Object.entries(SCALES)) {
    const lane = node(`${id}_lane`, SCALE_YARD.u1, s.v);
    const w = node(`${id}_w`, s.u - SCALE_HALF_LEN - 4, s.v);
    const c = node(`${id}_c`, s.u, s.v);
    const e = node(`${id}_e`, s.u + SCALE_HALF_LEN + 4, s.v);
    const merge = node(`${id}_merge`, SCALE_LANE.u1, s.v);
    edge('inside_gate', lane, w, c, e, merge, 'scales_east');
    edge(lane, 'exit_inside');
    scales[id] = {
      platform: spot(s.u, s.v, '+u'),
      queue: [spot(s.u - SCALE_HALF_LEN - 12, s.v, '+u'), spot(s.u - SCALE_HALF_LEN - 30, s.v + (s.v > 0 ? 4 : -4), '+u')],
      westNode: w,
      eastNode: e,
    };
  }
  node('scales_east', SCALES_MERGE_U, ROAD.main);
  node('west_main', ROAD.west, ROAD.main);
  edge('scales_east', 'west_main');

  // Площадка проверки
  node('hold', 626, 87);
  edge('inside_gate', 'hold');

  // Кольцевая дорога и места разгрузки/погрузки
  node('nw', ROAD.west, ROAD.north);
  node('sw', ROAD.west, ROAD.south);
  node('ne', ROAD.east, ROAD.north);
  node('se', ROAD.east, ROAD.south);
  edge('sw', 'west_main', 'nw');
  edge('se', 'ne');
  const bays: SiteDTO['slots']['bays'] = {};
  const northIds = (Object.keys(BAYS) as BayId[]).filter((id) => BAYS[id].side === 'north').sort((a, b) => BAYS[a].u - BAYS[b].u);
  const southIds = (Object.keys(BAYS) as BayId[]).filter((id) => BAYS[id].side === 'south').sort((a, b) => BAYS[a].u - BAYS[b].u);
  const chain = (ids: BayId[], roadV: number, from: string, to: string) => {
    let prev = from;
    for (const id of ids) {
      const { u } = BAYS[id];
      const onRoad = node(`road_${id}`, u, roadV);
      const bay = node(`bay_${id}`, u, bayV(id));
      edge(prev, onRoad);
      edge(onRoad, bay);
      prev = onRoad;
      bays[id] = {
        spot: spot(u, bayV(id), '+v'),
        queue: [spot(u - 32, roadV, '+u'), spot(u - 54, roadV, '+u')],
        node: bay,
      };
    }
    edge(prev, to);
  };
  chain(northIds, ROAD.north, 'nw', 'ne');
  chain(southIds, ROAD.south, 'sw', 'se');

  const gateQueue = (lane: 'booked' | 'walk_in') =>
    [0, 1, 2, 3].map((i) => spot(GATE_U - 8 - i * 20, i === 0 ? LANE_V[lane] : LANE_V[lane] * Math.max(0, 1 - i / 3), '+u'));

  return {
    graph: {
      nodes: [...g.nodes].map(([id, at]) => ({ id, at })),
      edges: g.edges,
    },
    slots: {
      parking,
      gateQueue: { booked: gateQueue('booked'), walk_in: gateQueue('walk_in') },
      gateNodes: { booked: 'gate_booked', walk_in: 'gate_walk_in', exit: 'gate_exit' },
      scales,
      bays,
      hold: { spots: [spot(610, 80, '+u'), spot(626, 80, '+u'), spot(642, 80, '+u')], node: 'hold' },
      exitPath: ['exit_inside', 'gate_exit', 'lane_exit_start', 'lane_split', 'park_exit_road', 'park_entry_road', 'junction'],
      junctionNode: 'junction',
      parkingEntryNode: 'park_entry_road',
      parkingExitNode: 'park_exit_road',
    },
  };
}

/** Полный ГИС-слой площадки. */
export function buildSite(): SiteDTO {
  const { graph, slots } = buildGraph();
  const all = [toLonLat(-60, -380), toLonLat(FENCE.u1 + 60, FENCE.v1 + 60), toLonLat(-60, FENCE.v1 + 60), toLonLat(FENCE.u1 + 60, -380)];
  const lons = all.map((p) => p[0]);
  const lats = all.map((p) => p[1]);
  return {
    name: t(DEMO_PLANT_NAME.ru, DEMO_PLANT_NAME.kk, DEMO_PLANT_NAME.en),
    center: toLonLat(900, 0),
    bounds: [
      [Math.min(...lons), Math.min(...lats)],
      [Math.max(...lons), Math.max(...lats)],
    ],
    gate: toLonLat(GATE_U, 0),
    junction: toLonLat(0, 0),
    arrivalRadiusM: ARRIVAL_RADIUS_M,
    features: buildFeatures(),
    graph,
    slots,
    source: 'Генплан демо-завода (вымышленная площадка), подложка © OpenStreetMap',
  };
}

/**
 * Координаты точки завода по ГИС-слою (единый источник геометрии): центр объекта с этим pointId.
 * Для КПП — линия шлагбаумов, для стоянки — центр площадки.
 */
export function pointLonLat(site: SiteDTO, pointId: string): LonLat | null {
  if (pointId === 'gate1') return site.gate;
  if (pointId === 'exit1') return site.gate;
  const kinds: readonly SiteFeatureKind[] = ['weighbridge', 'bay', 'parking'];
  const f = site.features.find((x) => x.properties.pointId === pointId && kinds.includes(x.properties.kind));
  if (!f || f.geometry.type !== 'Polygon') return null;
  const ring = f.geometry.coordinates[0]!.slice(0, -1);
  return [
    round7(ring.reduce((s, p) => s + p[0], 0) / ring.length),
    round7(ring.reduce((s, p) => s + p[1], 0) / ring.length),
  ];
}

let cachedSite: SiteDTO | null = null;
/** ГИС-слой демо-завода (строится один раз). */
export function demoSite(): SiteDTO {
  cachedSite ??= buildSite();
  return cachedSite;
}
