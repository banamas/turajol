/**
 * План въезда на завод для водителя — из ГИС-слоя площадки (bootstrap.site), в настоящих координатах.
 *
 * Без карты и подложки: телефону в кабине нужна понятная схема «где я и куда ехать», а не GIS-клиент.
 * Координаты WGS 84 переводим в метры (равнопромежуточная проекция вокруг ворот — на 1 км ошибка
 * доли метра) и поворачиваем так, чтобы подъездная дорога шла слева направо, к воротам:
 *   x — метры вдоль дороги от линии шлагбаумов (к заводу — вправо);
 *   y — метры поперёк, экранная ось вниз (левая сторона по ходу движения — вверху).
 * Так водитель видит план «как едет»: стоянка слева от дороги — сверху, выезд — снизу.
 */
import type { GateLane, LonLat, SiteDTO, SiteFeature } from '@tz/shared';

export interface Vec {
  x: number;
  y: number;
}

export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** На чём сосредоточен план: стоянка (ждёт вызова) или ворота КПП (вызвали). */
export type PlanFocus = 'parking' | 'gate';

const DEG = Math.PI / 180;

/** Метров в градусе широты/долготы на заданной широте (эллипсоид WGS 84). */
function metresPerDegree(latDeg: number): { lat: number; lon: number } {
  const phi = latDeg * DEG;
  return {
    lat: 111132.954 - 559.822 * Math.cos(2 * phi) + 1.175 * Math.cos(4 * phi),
    lon: 111412.84 * Math.cos(phi) - 93.5 * Math.cos(3 * phi),
  };
}

/** Перевод [долгота, широта] → точка плана (метры, ось дороги — вправо). */
export function planProjection(site: Pick<SiteDTO, 'gate' | 'junction'>): (at: LonLat) => Vec {
  const [lon0, lat0] = site.gate;
  const m = metresPerDegree(lat0);
  const toEN = ([lon, lat]: LonLat) => ({ e: (lon - lon0) * m.lon, n: (lat - lat0) * m.lat });
  // Направление подъездной дороги: от съезда с трассы к воротам.
  const j = toEN(site.junction);
  const len = Math.hypot(j.e, j.n) || 1;
  const dir = { e: -j.e / len, n: -j.n / len };
  return (at) => {
    const p = toEN(at);
    const along = p.e * dir.e + p.n * dir.n;
    const left = p.n * dir.e - p.e * dir.n;
    return { x: along, y: -left };
  };
}

/** Куда на плане смотрит север (единичный вектор) — для стрелки компаса. */
export function northOnPlan(site: Pick<SiteDTO, 'gate' | 'junction'>): Vec {
  const project = planProjection(site);
  const origin = project(site.gate);
  const north = project([site.gate[0], site.gate[1] + 0.001]);
  const dx = north.x - origin.x;
  const dy = north.y - origin.y;
  const len = Math.hypot(dx, dy) || 1;
  return { x: dx / len, y: dy / len };
}

// ───────────────────────────── Геометрия объектов ─────────────────────────────

function ringOf(feature: SiteFeature): LonLat[] {
  const g = feature.geometry;
  if (g.type === 'Polygon') return g.coordinates[0] ?? [];
  if (g.type === 'LineString') return g.coordinates;
  return [g.coordinates];
}

export function boxOf(points: readonly Vec[]): Box | null {
  if (points.length === 0) return null;
  const xs = points.map((p) => p.x);
  const ys = points.map((p) => p.y);
  const x = Math.min(...xs);
  const y = Math.min(...ys);
  return { x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y };
}

/** Пересечение двух рамок; null — не пересекаются. */
export function intersectBox(a: Box, b: Box): Box | null {
  const x = Math.max(a.x, b.x);
  const y = Math.max(a.y, b.y);
  const w = Math.min(a.x + a.w, b.x + b.w) - x;
  const h = Math.min(a.y + a.h, b.y + b.h) - y;
  return w > 0 && h > 0 ? { x, y, w, h } : null;
}

function unionBox(boxes: readonly (Box | null)[]): Box | null {
  const points = boxes.flatMap((b) =>
    b === null
      ? []
      : [
          { x: b.x, y: b.y },
          { x: b.x + b.w, y: b.y + b.h },
        ],
  );
  return boxOf(points);
}

function pad(box: Box, dx: number, dy: number): Box {
  return { x: box.x - dx, y: box.y - dy, w: box.w + 2 * dx, h: box.h + 2 * dy };
}

function centroid(points: readonly Vec[]): Vec {
  // Замкнутое кольцо повторяет первую точку в конце — не считаем её дважды.
  const first = points[0];
  const last = points.at(-1);
  const closed =
    points.length > 1 &&
    first !== undefined &&
    last !== undefined &&
    first.x === last.x &&
    first.y === last.y;
  const ring = closed ? points.slice(0, -1) : points;
  const n = Math.max(1, ring.length);
  return { x: ring.reduce((s, p) => s + p.x, 0) / n, y: ring.reduce((s, p) => s + p.y, 0) / n };
}

function contains(box: Box, p: Vec): boolean {
  return p.x >= box.x && p.x <= box.x + box.w && p.y >= box.y && p.y <= box.y + box.h;
}

// ───────────────────────────── План ─────────────────────────────

export interface PlanShape {
  id: string;
  points: Vec[];
}

export interface PlanLane extends PlanShape {
  lane: GateLane;
  feature: SiteFeature;
  widthM: number;
  /** Полоса водителя («По записи»). */
  mine: boolean;
  /** Номер полосы слева направо по ходу движения (0 — крайняя левая). */
  order: number;
}

export interface PlanBuilding extends PlanShape {
  center: Vec;
  /** Подпись на языке водителя выбирает компонент; здесь — ссылка на объект. */
  feature: SiteFeature;
}

export interface EntrancePlan {
  view: Box;
  fence: PlanShape | null;
  roads: (PlanShape & { widthM: number })[];
  parking: (PlanShape & { center: Vec }) | null;
  stalls: PlanShape[];
  lanes: PlanLane[];
  barriers: PlanShape[];
  buildings: PlanBuilding[];
  gatehouse: PlanBuilding | null;
  scales: PlanShape[];
  camera: Vec | null;
  /** Путь водителя: со стоянки по подъездной дороге в свою полосу и за шлагбаум. */
  route: Vec[];
  /** Точка, где дорога уходит за левый край плана, — «с трассы». */
  roadEntry: Vec | null;
  north: Vec;
  /** Длина масштабной линейки, м (круглое число ≈ пятая часть ширины плана). */
  scaleBarM: number;
}

const NICE_LENGTHS = [5, 10, 20, 25, 50, 100, 200, 250, 500] as const;

export function niceScaleBar(viewWidthM: number): number {
  const target = viewWidthM / 5;
  let best: number = NICE_LENGTHS[0];
  for (const length of NICE_LENGTHS) if (length <= target) best = length;
  return best;
}

/** Поля вокруг объектов плана, м: сверху и снизу больше — там подписи. */
const VIEW_PAD = { parking: { x: 14, y: 22 }, gate: { x: 10, y: 16 } } as const;
/** Здания у стоянки (пункт отдыха) показываем, если они ближе этого к её краю, м. */
const NEAR_PARKING_M = 45;
/** Ширина, если генплан её не указал: полоса КПП 3,5 м, дорога 8 м. */
const DEFAULT_LANE_WIDTH_M = 3.5;
const DEFAULT_ROAD_WIDTH_M = 8;

export function buildEntrancePlan(
  site: SiteDTO,
  focus: PlanFocus,
  myLane: GateLane = 'booked',
): EntrancePlan {
  const project = planProjection(site);
  const shape = (f: SiteFeature): PlanShape => ({ id: f.id, points: ringOf(f).map(project) });
  const ofKind = (kind: SiteFeature['properties']['kind']) =>
    site.features.filter((f) => f.properties.kind === kind);

  const parkingFeature = ofKind('parking')[0] ?? null;
  const parkingShape = parkingFeature === null ? null : shape(parkingFeature);
  const parkingBox = parkingShape === null ? null : boxOf(parkingShape.points);

  const laneShapes = ofKind('lane').flatMap((f) => {
    const lane = f.properties.lane;
    return lane === null
      ? []
      : [{ ...shape(f), lane, feature: f, widthM: f.properties.widthM ?? DEFAULT_LANE_WIDTH_M }];
  });
  // Порядок полос слева направо — по смещению конца полосы поперёк дороги (вверху — левее).
  const byLeft = [...laneShapes].sort((a, b) => (a.points.at(-1)?.y ?? 0) - (b.points.at(-1)?.y ?? 0));
  const lanes: PlanLane[] = laneShapes.map((l) => ({
    ...l,
    mine: l.lane === myLane,
    order: byLeft.indexOf(l),
  }));

  const barriers = ofKind('barrier').map(shape);
  const building = (f: SiteFeature): PlanBuilding => {
    const s = shape(f);
    return { ...s, center: centroid(s.points), feature: f };
  };
  const gatehouseFeature = ofKind('gatehouse')[0] ?? null;
  const gatehouse = gatehouseFeature === null ? null : building(gatehouseFeature);

  const gateBox = unionBox([
    boxOf(lanes.flatMap((l) => l.points)),
    boxOf(barriers.flatMap((b) => b.points)),
    gatehouse === null ? null : boxOf(gatehouse.points),
  ]);

  const nearParking = parkingBox === null ? null : pad(parkingBox, NEAR_PARKING_M, NEAR_PARKING_M);
  const buildings = ofKind('building')
    .map(building)
    .filter((b) => nearParking !== null && contains(nearParking, b.center));

  // Маршрут: выезд со стоянки (вершина графа) → начало своей полосы → вдоль полосы за шлагбаум.
  const exitNode = site.graph.nodes.find((n) => n.id === site.slots.parkingExitNode);
  const myLaneShape = lanes.find((l) => l.mine);
  const route = [...(exitNode ? [project(exitNode.at)] : []), ...(myLaneShape?.points ?? [])];

  const routeBox = boxOf(route);
  const core =
    focus === 'parking'
      ? unionBox([parkingBox, gateBox, ...buildings.map((b) => boxOf(b.points))])
      : unionBox([gateBox, routeBox]);
  const padding = VIEW_PAD[focus];
  const view = pad(core ?? { x: -50, y: -50, w: 100, h: 100 }, padding.x, padding.y);

  const road = (f: SiteFeature) => ({ ...shape(f), widthM: f.properties.widthM ?? DEFAULT_ROAD_WIDTH_M });
  const accessRoads = ofKind('access_road').map(road);
  const innerRoads = ofKind('road').map(road);
  const roadStart = accessRoads[0]?.points[0] ?? null;
  const roadEntry = roadStart === null ? null : { x: Math.max(roadStart.x, view.x), y: roadStart.y };

  const fenceFeature = ofKind('fence')[0] ?? null;
  const cameraFeature = ofKind('camera')[0] ?? null;

  return {
    view,
    fence: fenceFeature === null ? null : shape(fenceFeature),
    roads: [...accessRoads, ...innerRoads],
    parking: parkingShape === null ? null : { ...parkingShape, center: centroid(parkingShape.points) },
    stalls: focus === 'parking' ? ofKind('stall').map(shape) : [],
    lanes,
    barriers,
    // Здания за кадром не рисуем и не подписываем (подписи иначе попали бы в текст страницы).
    buildings: buildings.filter((b) => contains(view, b.center)),
    gatehouse,
    scales: ofKind('weighbridge').map(shape),
    camera: cameraFeature === null ? null : (shape(cameraFeature).points[0] ?? null),
    route,
    roadEntry,
    north: northOnPlan(site),
    scaleBarM: niceScaleBar(view.w),
  };
}

/** Где своя полоса среди полос КПП — словами для водителя: «крайняя левая», «средняя», «2-я слева». */
export type LanePosition =
  { kind: 'leftmost' } | { kind: 'rightmost' } | { kind: 'middle' } | { kind: 'nth'; n: number };

export function lanePosition(lanes: readonly Pick<PlanLane, 'mine' | 'order'>[]): LanePosition | null {
  const mine = lanes.find((lane) => lane.mine);
  if (!mine || lanes.length < 2) return null;
  if (mine.order === 0) return { kind: 'leftmost' };
  if (mine.order === lanes.length - 1) return { kind: 'rightmost' };
  if (lanes.length === 3) return { kind: 'middle' };
  return { kind: 'nth', n: mine.order + 1 };
}

/** Наконечник стрелки (треугольник) в конце ломаной — по направлению последнего отрезка. */
export function arrowHead(points: readonly Vec[], size: number): Vec[] {
  const end = points.at(-1);
  const prev = points.at(-2);
  if (!end || !prev) return [];
  const len = Math.hypot(end.x - prev.x, end.y - prev.y) || 1;
  const dx = (end.x - prev.x) / len;
  const dy = (end.y - prev.y) / len;
  const back = { x: end.x - dx * size, y: end.y - dy * size };
  const half = size * 0.6;
  return [
    end,
    { x: back.x - dy * half, y: back.y + dx * half },
    { x: back.x + dy * half, y: back.y - dx * half },
  ];
}

/** Строка координат для SVG: «x1,y1 x2,y2 …» с округлением до дециметра. */
export function svgPoints(points: readonly Vec[]): string {
  return points.map((p) => `${Math.round(p.x * 10) / 10},${Math.round(p.y * 10) / 10}`).join(' ');
}
