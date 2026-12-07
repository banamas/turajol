/**
 * Рейсы → цели анимации: где каждая машина должна быть прямо сейчас.
 *   en_route — по GPS на своём маршруте (без GPS — примерно, по остатку пути);
 *   на территории — место из computeStations;
 *   completed — выезд (только для машин, которые были на карте).
 * Записанные, но не выехавшие машины на карте не рисуются: их место — в «Окнах на сегодня».
 */
import type { SupplierDTO, VisitDTO } from '@tz/shared';
import type { Station } from '../site/stations';
import type { TruckTarget } from './animator';
import { estimateOnRoute, locateOnRoute, routeIdOf, type RouteTrack } from './routeTracks';

export interface TargetInput {
  readonly visits: readonly VisitDTO[];
  readonly stations: ReadonlyMap<string, Station>;
  readonly routes: ReadonlyMap<string, RouteTrack>;
  readonly suppliers: ReadonlyMap<string, SupplierDTO>;
}

function enRouteTarget(visit: VisitDTO, input: TargetInput): TruckTarget | null {
  const routeId = routeIdOf(visit.supplierId, input.suppliers);
  const track = routeId ? input.routes.get(routeId) : undefined;
  const { lat, lon, distanceKm } = visit.eta;
  if (lat !== null && lon !== null) {
    const located = track ? locateOnRoute(track, [lon, lat]) : null;
    if (track && located) return { kind: 'route', visitId: visit.id, routeId: track.id, distance: located.distance, estimated: false };
    return { kind: 'free', visitId: visit.id, at: [lon, lat] };
  }
  if (track && distanceKm !== null) {
    return { kind: 'route', visitId: visit.id, routeId: track.id, distance: estimateOnRoute(track, distanceKm).distance, estimated: true };
  }
  return null;
}

export function buildTargets(input: TargetInput): TruckTarget[] {
  const targets: TruckTarget[] = [];
  for (const visit of input.visits) {
    if (visit.status === 'en_route') {
      const target = enRouteTarget(visit, input);
      if (target) targets.push(target);
      continue;
    }
    if (visit.status === 'completed') {
      targets.push({ kind: 'exit', visitId: visit.id });
      continue;
    }
    const station = input.stations.get(visit.id);
    if (station) targets.push({ kind: 'site', visitId: visit.id, station });
  }
  return targets;
}
