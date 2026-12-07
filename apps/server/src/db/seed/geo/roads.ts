/**
 * Маршруты подвоза по настоящим дорогам — единый источник геометрии, расстояний и времени в пути
 * для сида, симулятора и тестов.
 *
 * routes.json — выгрузка OSRM по графу OpenStreetMap (данные © участники OpenStreetMap, ODbL):
 * полилиния [широта, долгота] от места погрузки до съезда с трассы KAZ01 к заводу, длина и время
 * по дорожному графу до этого съезда. Подъездная дорога «съезд → буферная стоянка → КПП» берётся
 * из ГИС-слоя площадки, поэтому каждый маршрут заканчивается ровно в точке ворот (site.gate) —
 * там же, где центр зоны прибытия. Поменять маршрут = поменять одну запись в routes.json.
 */
import type { LonLat, SiteDTO } from '@tz/shared';
import { z } from 'zod';
import { demoSite } from '../site/layout';
import raw from './routes.json' with { type: 'json' };

/** [широта, долгота] — формат полилиний маршрутов в БД и RouteDTO. */
export type LatLon = [number, number];

const EARTH_RADIUS_KM = 6371.0088;
const DEG = Math.PI / 180;

/**
 * Средняя скорость грузовика на подъездной дороге (поворот с трассы, мимо стоянки к полосам КПП), км/ч.
 * Нужна, чтобы добавить к времени OSRM «до съезда» последние ~0,6 км до ворот.
 */
const ACCESS_ROAD_SPEED_KMH = 25;
/** Конец маршрута из файла считается съездом с трассы, если совпал с ним с точностью до 10 м. */
const JUNCTION_MATCH_KM = 0.01;

const LatLonSchema = z.tuple([z.number().min(-90).max(90), z.number().min(-180).max(180)]);

const RouteFixtureSchema = z.object({
  supplierId: z.string().min(1),
  /** Место погрузки (до привязки к дороге). */
  origin: LatLonSchema,
  /** Длина по дорогам до съезда с трассы, км. */
  lengthKm: z.number().positive(),
  /** Время в пути до съезда с трассы, мин. */
  typicalMinutes: z.number().positive(),
  polyline: z.array(LatLonSchema).min(2),
});
export type RouteFixture = z.infer<typeof RouteFixtureSchema>;

const RoutesFileSchema = z.object({
  source: z.string(),
  generatedAt: z.string(),
  /** Съезд с трассы к заводу — общий конец всех полилиний. */
  junction: LatLonSchema,
  accessBearingDeg: z.number(),
  routes: z.array(RouteFixtureSchema).min(1),
  note: z.string().optional(),
});
export type RoutesFile = z.infer<typeof RoutesFileSchema>;

/** Файл маршрутов, проверенный по схеме при загрузке модуля: битый файл не доедет до БД. */
export const ROUTES_FILE: RoutesFile = RoutesFileSchema.parse(raw);

export function haversineKm(a: readonly [number, number], b: readonly [number, number]): number {
  const dLat = (b[0] - a[0]) * DEG;
  const dLon = (b[1] - a[1]) * DEG;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a[0] * DEG) * Math.cos(b[0] * DEG) * Math.sin(dLon / 2) ** 2;
  return 2 * EARTH_RADIUS_KM * Math.asin(Math.min(1, Math.sqrt(h)));
}

export function polylineLengthKm(points: readonly (readonly [number, number])[]): number {
  let total = 0;
  for (let i = 1; i < points.length; i++) total += haversineKm(points[i - 1]!, points[i]!);
  return total;
}

const toLatLon = ([lon, lat]: LonLat): LatLon => [lat, lon];

/**
 * Подъездная дорога по ГИС-слою площадки, [широта, долгота]: съезд с трассы → въезд на буферную
 * стоянку → выезд со стоянки → ворота КПП. Работает с любым слоем по контракту SiteDTO.
 */
export function accessRoad(site: SiteDTO): LatLon[] {
  const nodeAt = (id: string): LonLat => {
    const node = site.graph.nodes.find((n) => n.id === id);
    if (!node) throw new Error(`Site graph has no node "${id}"`);
    return node.at;
  };
  const points = [site.junction, nodeAt(site.slots.parkingEntryNode), nodeAt(site.slots.parkingExitNode), site.gate].map(
    toLatLon,
  );
  return points.filter((p, i) => i === 0 || haversineKm(points[i - 1]!, p) > 0);
}

/** Маршрут от места погрузки до ворот завода. */
export interface RoadRoute {
  readonly supplierId: string;
  /** [широта, долгота]: дорога из routes.json + подъездная дорога; последняя точка — ровно site.gate. */
  readonly polyline: LatLon[];
  /** Расстояние по дорогам до ворот, км (OSRM до съезда + подъездная дорога), с точностью 0,1 км. */
  readonly roadKm: number;
  /**
   * Длина самой полилинии, км. OSRM отдаёт упрощённую геометрию: на изгибах она срезает углы
   * и бывает на 0,2–5 % короче дороги. По полилинии едет симулятор и считается прогноз,
   * поэтому профиль скорости строится по этой длине.
   */
  readonly polylineKm: number;
  /** Типичное время до ворот, мин: OSRM до съезда + подъездная дорога. */
  readonly typicalMinutes: number;
}

export function routeFixture(supplierId: string, file: RoutesFile = ROUTES_FILE): RouteFixture {
  const fixture = file.routes.find((r) => r.supplierId === supplierId);
  if (!fixture) throw new Error(`No road route for supplier ${supplierId} in routes.json`);
  return fixture;
}

/** Склеить дорогу до съезда с подъездной дорогой площадки: точка съезда не дублируется. */
function joinAtJunction(road: readonly LatLon[], access: readonly LatLon[], supplierId: string): LatLon[] {
  const end = road[road.length - 1]!;
  const junction = access[0]!;
  if (haversineKm(end, junction) > JUNCTION_MATCH_KM) {
    throw new Error(`Route ${supplierId} ends ${haversineKm(end, junction).toFixed(3)} km away from the site junction`);
  }
  return [...road.slice(0, -1).map(([lat, lon]): LatLon => [lat, lon]), ...access];
}

const round1 = (x: number) => Math.round(x * 10) / 10;

export function buildRoadRoute(supplierId: string, site: SiteDTO = demoSite(), file: RoutesFile = ROUTES_FILE): RoadRoute {
  const fixture = routeFixture(supplierId, file);
  const access = accessRoad(site);
  const accessKm = polylineLengthKm(access);
  const polyline = joinAtJunction(fixture.polyline, access, supplierId);
  return {
    supplierId,
    polyline,
    roadKm: round1(fixture.lengthKm + accessKm),
    polylineKm: polylineLengthKm(polyline),
    typicalMinutes: Math.round(fixture.typicalMinutes + (accessKm / ACCESS_ROAD_SPEED_KMH) * 60),
  };
}

const cache = new Map<string, RoadRoute>();
/** Маршрут демо-мира до ворот демо-завода (строится один раз на поставщика). */
export function roadRoute(supplierId: string): RoadRoute {
  let route = cache.get(supplierId);
  if (!route) {
    route = buildRoadRoute(supplierId);
    cache.set(supplierId, route);
  }
  return route;
}
