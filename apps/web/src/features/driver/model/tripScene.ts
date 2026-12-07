/**
 * Что показать на карте рейса — чистая функция от рейса и ГИС-слоя завода:
 *   до выезда      — весь маршрут от карьера до КПП, машина в начале;
 *   в пути        — своя машина на маршруте, пройденное серым, оставшееся ярко;
 *   у завода      — машина на своём месте (машино-место, очередь КПП, платформа весов, место разгрузки),
 *                   подсвечено, куда ехать дальше, и путь туда по проездам завода;
 *   рейс закрыт   — весь маршрут рейса целиком.
 *
 * Здесь нет MapLibre: только координаты [долгота, широта] — проверяется юнит-тестами.
 */
import type { SiteDTO, SiteSpot, VisitDTO } from '@tz/shared';
import { bearingDeg, normalizeDeg, type LonLat } from '@/features/map/geo/geodesy';
import { makePolyline, pointAt, projectOnPolyline, slicePolyline, type Polyline } from '@/features/map/geo/polyline';
import type { SiteRouter } from '@/features/map/site/router';
import { OFF_ROUTE_M, type RouteTrack } from '@/features/map/trucks/routeTracks';
import type { InstructionKind } from './instruction';

/** Как ставить камеру: весь маршрут, машина и остаток пути, завод крупно (3D), завод целиком. */
export type CameraMode = 'route' | 'truck' | 'site' | 'plant';

/** Куда ехать дальше на территории: машино-место, полоса КПП, весы, место разгрузки, выезд, площадка проверки. */
export type TargetKind = 'stall' | 'parking' | 'lane' | 'scale' | 'bay' | 'exit' | 'hold';

export interface SceneTarget {
  readonly kind: TargetKind;
  /** Точка метки. */
  readonly at: LonLat;
  /** Объект генплана, который подсветить (контур); null — только метка. */
  readonly featureId: string | null;
}

export interface SceneTruck {
  readonly at: LonLat;
  /** Курс, градусы от севера. */
  readonly heading: number;
  /** Место примерное (нет GPS — по кнопке «Выехал» и остатку пути). */
  readonly estimated: boolean;
}

export interface TripScene {
  /** Маршрут рейса целиком (до КПП) — для кадра «весь маршрут»; null — маршрута нет. */
  readonly route: readonly LonLat[] | null;
  /** Пройденная часть (серая). */
  readonly passed: readonly LonLat[] | null;
  /** Оставшаяся часть (ярко). */
  readonly ahead: readonly LonLat[] | null;
  /** Откуда рейс (карьер, получатель). */
  readonly origin: LonLat | null;
  readonly truck: SceneTruck | null;
  readonly target: SceneTarget | null;
  /** Путь по проездам завода до цели. */
  readonly path: readonly LonLat[] | null;
  /** Своё машино-место (номер 1…N), если сервер его закрепил. */
  readonly stall: { readonly number: number; readonly at: LonLat; readonly featureId: string } | null;
  readonly camera: CameraMode;
  /**
   * Ключ кадра: сменился — камера переезжает сама (новый этап). Внутри этапа камера не дёргается,
   * пока водитель сам двигает карту.
   */
  readonly cameraKey: string;
}

export interface SceneInput {
  readonly visit: VisitDTO | null;
  readonly kind: InstructionKind | null;
  readonly site: SiteDTO;
  /** Маршрут рейса (по поставщику/получателю); null — неизвестен («Не знаю / другое»). */
  readonly track: RouteTrack | null;
  readonly router: SiteRouter;
  /** Точка разгрузки/погрузки материала по справочнику. */
  readonly materialPoint: (materialId: string) => string | null;
}

const IDLE: TripScene = {
  route: null,
  passed: null,
  ahead: null,
  origin: null,
  truck: null,
  target: null,
  path: null,
  stall: null,
  camera: 'plant',
  cameraKey: 'idle',
};

/** Этапы до выезда (и пока окно подбирается): весь маршрут, машина в начале. */
const BEFORE_ROAD: ReadonlySet<InstructionKind> = new Set(['leave_later', 'leave_now', 'reslot', 'breakdown', 'cancelled']);

// ───────────────────────────── Маршрут ─────────────────────────────

function gpsOf(visit: VisitDTO): LonLat | null {
  const { lat, lon } = visit.eta;
  return lat === null || lon === null ? null : [lon, lat];
}

interface RoadPosition {
  readonly distance: number;
  readonly truck: SceneTruck;
}

/** Где машина на линии маршрута: по GPS, иначе по остатку пути, иначе в начале (примерно). */
export function roadPosition(line: Polyline, visit: VisitDTO): RoadPosition {
  const gps = gpsOf(visit);
  if (gps) {
    const proj = projectOnPolyline(line, gps);
    const on = pointAt(line, proj.distance);
    // Съехал с маршрута дальше 1,5 км — рисуем по GPS, а не притягиваем к линии.
    if (proj.offsetM > OFF_ROUTE_M) return { distance: proj.distance, truck: { at: gps, heading: on.heading, estimated: false } };
    return { distance: proj.distance, truck: { at: on.at, heading: on.heading, estimated: false } };
  }
  const remainingKm = visit.eta.distanceKm;
  const distance = remainingKm === null ? 0 : Math.max(0, line.length - remainingKm * 1000);
  const p = pointAt(line, distance);
  return { distance, truck: { at: p.at, heading: p.heading, estimated: true } };
}

// ───────────────────────────── Территория ─────────────────────────────

interface Place {
  readonly at: LonLat;
  readonly heading: number;
  /** Вершина графа проездов, откуда машина поедет дальше. */
  readonly node: string;
}

const placeOf = (spot: SiteSpot, node: string): Place => ({ at: spot.at, heading: spot.headingDeg, node });

function featureCenter(site: SiteDTO, id: string): LonLat | null {
  const feature = site.features.find((f) => f.id === id);
  if (!feature) return null;
  const g = feature.geometry;
  if (g.type === 'Point') return g.coordinates;
  const ring = g.type === 'Polygon' ? (g.coordinates[0] ?? []) : g.coordinates;
  if (ring.length === 0) return null;
  return [ring.reduce((s, p) => s + p[0], 0) / ring.length, ring.reduce((s, p) => s + p[1], 0) / ring.length];
}

/** Объект генплана по точке завода (весы, место разгрузки) — полигон, а не подпись. */
function featureByPoint(site: SiteDTO, pointId: string, kind: 'weighbridge' | 'bay'): string | null {
  return site.features.find((f) => f.properties.kind === kind && f.properties.pointId === pointId)?.id ?? null;
}

function featureByKind(site: SiteDTO, kind: 'parking' | 'hold_area'): string | null {
  return site.features.find((f) => f.properties.kind === kind)?.id ?? null;
}

function barrierOf(site: SiteDTO, lane: 'booked' | 'exit'): string | null {
  return site.features.find((f) => f.properties.kind === 'barrier' && f.properties.lane === lane)?.id ?? null;
}

/** Путь по графу от места from до вершины toNode и дальше до точки end (если задана). */
function sitePath(router: SiteRouter, from: Place, toNode: string, end: LonLat | null): LonLat[] | null {
  const nodes = router.path(from.node, toNode);
  if (!nodes) return null;
  const points: LonLat[] = [from.at, ...nodes.map((id) => router.coord(id))];
  if (end) points.push(end);
  return points.length >= 2 ? points : null;
}

function scaleIdOf(visit: VisitDTO, site: SiteDTO): string | null {
  if (visit.weighbridgeId && site.slots.scales[visit.weighbridgeId]) return visit.weighbridgeId;
  return Object.keys(site.slots.scales)[0] ?? null;
}

function bayIdOf(visit: VisitDTO, input: SceneInput): string | null {
  const bays = input.site.slots.bays;
  if (visit.pointId && bays[visit.pointId]) return visit.pointId;
  const fallback = input.materialPoint(visit.materialId);
  return fallback && bays[fallback] ? fallback : null;
}

interface SiteStage {
  readonly truck: Place | null;
  readonly target: SceneTarget | null;
  readonly path: readonly LonLat[] | null;
}

/** Своё машино-место: номер от сервера → место генплана stall_N. */
function stallOf(visit: VisitDTO, site: SiteDTO): TripScene['stall'] {
  const number = visit.parkingStall ?? null;
  if (number === null) return null;
  const spot = site.slots.parking[number - 1];
  if (!spot) return null;
  return { number, at: spot.at, featureId: spot.id };
}

function parkingPlace(visit: VisitDTO, site: SiteDTO): Place | null {
  const number = visit.parkingStall ?? null;
  const spot = number === null ? undefined : site.slots.parking[number - 1];
  if (spot) return placeOf(spot, spot.node);
  // Место не закреплено (старый сервер, мест не хватило) — у въезда на стоянку.
  const entry = site.graph.nodes.find((n) => n.id === site.slots.parkingEntryNode);
  return entry ? { at: entry.at, heading: 0, node: entry.id } : null;
}

function siteStage(kind: InstructionKind, visit: VisitDTO, input: SceneInput): SiteStage {
  const { site, router } = input;
  const slots = site.slots;
  const scaleId = scaleIdOf(visit, site);
  const scale = scaleId === null ? undefined : slots.scales[scaleId];
  const bayId = bayIdOf(visit, input);
  const bay = bayId === null ? undefined : slots.bays[bayId];
  const scaleTarget = (): SceneTarget | null =>
    scale && scaleId ? { kind: 'scale', at: scale.platform.at, featureId: featureByPoint(site, scaleId, 'weighbridge') } : null;
  const bayTarget = (): SceneTarget | null =>
    bay && bayId ? { kind: 'bay', at: bay.spot.at, featureId: featureByPoint(site, bayId, 'bay') } : null;
  const platform = scale ? placeOf(scale.platform, scale.westNode) : null;
  const platformBack = scale
    ? { at: scale.platform.at, heading: normalizeDeg(scale.platform.headingDeg + 180), node: scale.eastNode }
    : null;
  const atBay = bay ? placeOf(bay.spot, bay.node) : null;

  switch (kind) {
    case 'wait':
    case 'standby': {
      const stall = stallOf(visit, site);
      const truck = parkingPlace(visit, site);
      const target: SceneTarget | null = stall
        ? { kind: 'stall', at: stall.at, featureId: stall.featureId }
        : truck
          ? { kind: 'parking', at: featureCenter(site, featureByKind(site, 'parking') ?? '') ?? truck.at, featureId: featureByKind(site, 'parking') }
          : null;
      return { truck, target, path: null };
    }
    case 'go_gate': {
      const truck = parkingPlace(visit, site);
      const lane = slots.gateQueue.booked[0];
      const target: SceneTarget | null = lane ? { kind: 'lane', at: lane.at, featureId: barrierOf(site, 'booked') } : null;
      const path = truck ? sitePath(router, truck, slots.gateNodes.booked, null) : null;
      return { truck, target, path };
    }
    case 'to_scale': {
      const lane = slots.gateQueue.booked[0];
      const truck = lane ? placeOf(lane, slots.gateNodes.booked) : null;
      const path = truck && scale ? sitePath(router, truck, scale.westNode, scale.platform.at) : null;
      return { truck, target: scaleTarget(), path };
    }
    case 'weigh':
      // Второе взвешивание — машина заезжает с востока (от мест разгрузки).
      return { truck: visit.status === 'weigh_out' ? platformBack : platform, target: scaleTarget(), path: null };
    case 'unload':
    case 'load': {
      // Вес записан, машина ещё на платформе — путь к месту разгрузки; уже там — только метка.
      if (visit.status === 'weigh_in' && platform && bay) {
        const from = { ...platform, node: scale!.eastNode };
        return { truck: platform, target: bayTarget(), path: sitePath(router, from, bay.node, bay.spot.at) };
      }
      return { truck: atBay, target: bayTarget(), path: null };
    }
    case 'to_scale_out': {
      const path = atBay && scale ? sitePath(router, atBay, scale.eastNode, scale.platform.at) : null;
      return { truck: atBay, target: scaleTarget(), path };
    }
    case 'exit': {
      const exitNode = slots.gateNodes.exit;
      const exitAt = router.has(exitNode) ? router.coord(exitNode) : null;
      const from = platformBack ? { ...platformBack, node: scale!.westNode } : null;
      const path = from ? sitePath(router, from, exitNode, null) : null;
      return {
        truck: platformBack,
        target: exitAt ? { kind: 'exit', at: exitAt, featureId: barrierOf(site, 'exit') } : null,
        path,
      };
    }
    case 'hold': {
      const spot = slots.hold.spots[0];
      const truck = spot ? placeOf(spot, slots.hold.node) : null;
      const holdId = featureByKind(site, 'hold_area');
      return {
        truck,
        target: truck ? { kind: 'hold', at: (holdId && featureCenter(site, holdId)) || truck.at, featureId: holdId } : null,
        path: null,
      };
    }
    default:
      return { truck: null, target: null, path: null };
  }
}

/** Курс машины на месте: вдоль начала пути, если он есть (машина уже смотрит, куда поедет). */
function headingAlong(place: Place, path: readonly LonLat[] | null): number {
  const next = path?.[1];
  return next ? bearingDeg(place.at, next) : place.heading;
}

// ───────────────────────────── Сцена ─────────────────────────────

export function buildTripScene(input: SceneInput): TripScene {
  const { visit, kind, track, site } = input;
  if (visit === null || kind === null) return IDLE;
  const display = track ? makePolyline(track.display.map((p) => [p[0], p[1]] as LonLat)) : null;
  const route = display ? display.points : null;
  const origin = track ? track.origin : null;
  const base = { route, origin, stall: stallOf(visit, site) };

  if (kind === 'done') {
    return { ...base, passed: null, ahead: route, truck: null, target: null, path: null, camera: route ? 'route' : 'plant', cameraKey: `done:${visit.id}` };
  }

  if (BEFORE_ROAD.has(kind) || kind === 'drive') {
    const onRoad = kind === 'drive' || (kind === 'breakdown' && visit.status === 'en_route');
    if (!display || display.points.length < 2) {
      return { ...base, passed: null, ahead: null, truck: null, target: null, path: null, camera: 'plant', cameraKey: `${kind}:${visit.id}` };
    }
    if (!onRoad) {
      // До выезда машины на карте нет: начало рейса показывает пин «откуда». Отменённый рейс — серым.
      const cancelled = kind === 'cancelled';
      return {
        ...base,
        passed: cancelled ? display.points : null,
        ahead: cancelled ? null : display.points,
        truck: null,
        target: null,
        path: null,
        camera: 'route',
        cameraKey: `plan:${visit.id}:${cancelled ? 'off' : 'on'}`,
      };
    }
    const { distance, truck } = roadPosition(display, visit);
    return {
      ...base,
      passed: distance > 0 ? slicePolyline(display, 0, distance) : null,
      ahead: slicePolyline(display, distance, display.length),
      truck,
      target: null,
      path: null,
      camera: 'truck',
      cameraKey: `road:${visit.id}`,
    };
  }

  const stage = siteStage(kind, visit, input);
  const truck: SceneTruck | null = stage.truck
    ? { at: stage.truck.at, heading: headingAlong(stage.truck, stage.path), estimated: false }
    : null;
  return {
    ...base,
    passed: route,
    ahead: null,
    truck,
    target: stage.target,
    path: stage.path,
    camera: 'site',
    cameraKey: `site:${visit.id}:${kind}:${visit.status}`,
  };
}

/** Точки, которые должны войти в кадр (для «Моё место» и смены этапа). */
export function framePoints(scene: TripScene): LonLat[] {
  switch (scene.camera) {
    case 'route':
      return [...(scene.route ?? [])];
    case 'truck':
      return [...(scene.truck ? [scene.truck.at] : []), ...(scene.ahead ?? [])];
    case 'site': {
      const points: LonLat[] = [];
      if (scene.truck) points.push(scene.truck.at);
      if (scene.target) points.push(scene.target.at);
      if (scene.path) points.push(...scene.path);
      return points;
    }
    case 'plant':
      return [];
  }
}
