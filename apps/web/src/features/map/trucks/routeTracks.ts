/**
 * Маршруты подвоза для карты и для движения машин в пути.
 *
 * Сервер хранит маршрут как [широта, долгота] от погрузки до ворот завода (дорога OSRM до съезда
 * с трассы + подъездная дорога). Для карты переворачиваем в [долгота, широта]; если маршрут
 * кончается у съезда, дописываем подъездную дорогу по графу площадки — линия всегда доходит до КПП.
 * Точка съезда на маршруте — место, где машина «переходит» с трассы на проезды завода.
 */
import type { RouteDTO, SiteDTO, SupplierDTO } from '@tz/shared';
import { distanceM, type LonLat } from '../geo/geodesy';
import { makePolyline, pointAt, projectOnPolyline, type Polyline } from '../geo/polyline';
import type { SiteRouter } from '../site/router';

/** Маршрут считается подходящим к съезду, если его конец ближе этого. */
const JUNCTION_MATCH_M = 300;
/** GPS дальше этого от линии маршрута — машина съехала с маршрута, рисуем по GPS. */
export const OFF_ROUTE_M = 1_500;

export interface RouteTrack {
  readonly id: string;
  readonly name: string;
  /** Линия от погрузки до съезда (по ней едут машины в пути). */
  readonly line: Polyline;
  /** Для показа: маршрут + подъезд до КПП. */
  readonly display: readonly LonLat[];
  readonly origin: LonLat;
  /** Где на маршруте съезд с трассы (м от начала); null — маршрут к съезду не подходит. */
  readonly junctionDistance: number | null;
  readonly lengthKm: number;
  readonly typicalMinutes: number;
}

export function toLonLat(polyline: RouteDTO['polyline']): LonLat[] {
  return polyline.map(([lat, lon]) => [lon, lat] as const);
}

/** Подъезд от съезда до КПП (по записи) — по графу площадки. */
export function accessPath(site: Pick<SiteDTO, 'slots'>, router: SiteRouter): LonLat[] {
  const nodes = router.path(site.slots.junctionNode, site.slots.gateNodes.booked);
  return nodes ? nodes.map((id) => router.coord(id)) : [];
}

export function buildRouteTracks(routes: readonly RouteDTO[], site: Pick<SiteDTO, 'slots' | 'junction' | 'gate'>, router: SiteRouter): RouteTrack[] {
  const access = accessPath(site, router);
  return routes
    .filter((route) => route.polyline.length >= 2)
    .map((route) => {
      const points = toLonLat(route.polyline);
      const end = points[points.length - 1]!;
      const line = makePolyline(points);
      const atJunction = projectOnPolyline(line, site.junction);
      // Кончается у съезда (а не у ворот) — подъезд до КПП дорисовываем сами.
      const endsAtJunction = distanceM(end, site.junction) <= JUNCTION_MATCH_M && distanceM(end, site.junction) < distanceM(end, site.gate);
      return {
        id: route.id,
        name: route.name,
        line,
        display: endsAtJunction ? [...points, ...access.slice(1)] : points,
        origin: points[0]!,
        junctionDistance: atJunction.offsetM <= JUNCTION_MATCH_M ? atJunction.distance : null,
        lengthKm: route.lengthKm,
        typicalMinutes: route.typicalMinutes,
      };
    });
}

/** Маршрут рейса — по поставщику/получателю. */
export function routeIdOf(supplierId: string | null, suppliers: ReadonlyMap<string, SupplierDTO>): string | null {
  return supplierId ? (suppliers.get(supplierId)?.routeId ?? null) : null;
}

export interface RoutePosition {
  /** Пройдено от начала маршрута, м. */
  readonly distance: number;
  readonly at: LonLat;
  readonly heading: number;
}

/** GPS → положение на маршруте (или null, если машина далеко от него). */
export function locateOnRoute(track: RouteTrack, gps: LonLat): RoutePosition | null {
  const proj = projectOnPolyline(track.line, gps);
  if (proj.offsetM > OFF_ROUTE_M) return null;
  const p = pointAt(track.line, proj.distance);
  return { distance: proj.distance, at: p.at, heading: p.heading };
}

/** Без GPS, но с остатком пути (по кнопке «Выехал» и истории маршрута) — примерное место. */
export function estimateOnRoute(track: RouteTrack, remainingKm: number): RoutePosition {
  const distance = Math.max(0, track.line.length - remainingKm * 1000);
  const p = pointAt(track.line, distance);
  return { distance, at: p.at, heading: p.heading };
}
