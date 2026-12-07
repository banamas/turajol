/**
 * Сцена карты рейса из рейса и ГИС-слоя завода (bootstrap.site): граф проездов и маршруты считаются
 * один раз на площадку, сцена — при каждом обновлении рейса (GPS, смена этапа).
 * null — ГИС-слоя нет (сохранённый без связи ответ сервера прошлой версии): тогда экран без карты.
 */
import type { SiteDTO, VisitDTO } from '@tz/shared';
import { useMemo } from 'react';
import { useBootstrap } from '@/lib/bootstrap';
import { SiteRouter } from '@/features/map/site/router';
import { buildRouteTracks, type RouteTrack } from '@/features/map/trucks/routeTracks';
import { instructionKind } from '../model/instruction';
import { buildTripScene, type TripScene } from '../model/tripScene';

export interface TripGeo {
  readonly site: SiteDTO;
  readonly router: SiteRouter;
  readonly tracks: ReadonlyMap<string, RouteTrack>;
}

export function useTripGeo(): TripGeo | null {
  const { data, routes } = useBootstrap();
  const site: SiteDTO | undefined = data.site;
  return useMemo(() => {
    if (!site) return null;
    const router = new SiteRouter(site);
    return { site, router, tracks: new Map(buildRouteTracks(routes, site, router).map((track) => [track.id, track])) };
  }, [site, routes]);
}

export function useTripScene(geo: TripGeo | null, visit: VisitDTO | null): TripScene | null {
  const { supplier, material } = useBootstrap();
  return useMemo(() => {
    if (!geo) return null;
    const routeId = visit?.supplierId ? (supplier(visit.supplierId)?.routeId ?? null) : null;
    // Для карты «выезжать рано» и «пора выезжать» одинаковы — время выезда здесь не нужно.
    const kind = visit ? instructionKind(visit, 0, null) : null;
    return buildTripScene({
      visit,
      kind,
      site: geo.site,
      track: routeId === null ? null : (geo.tracks.get(routeId) ?? null),
      router: geo.router,
      materialPoint: (materialId) => material(materialId)?.pointId ?? null,
    });
  }, [geo, visit, supplier, material]);
}
