/**
 * Что выбрано на карте (машина, объект, маршрут) и «показать на карте» из любой панели.
 * Состояние живёт на экране диспетчера; панели получают только стабильные функции через контекст —
 * выбор машины не перерисовывает списки.
 */
import type { SiteDTO } from '@tz/shared';
import { createContext, useCallback, useContext, useMemo, useRef, useState, type ReactNode } from 'react';
import type { LonLat, MapController, MapObjectRef } from '@/features/map';

export type MapSelection =
  | { readonly kind: 'none' }
  | { readonly kind: 'truck'; readonly visitId: string }
  | { readonly kind: 'object'; readonly target: MapObjectRef; readonly at: LonLat }
  | { readonly kind: 'route'; readonly routeId: string; readonly at: LonLat };

export interface MapFocusApi {
  /** Выбрать машину, открыть её карточку и показать на карте. */
  showVisit(visitId: string): void;
  /** Показать объект генплана (по id объекта или pointId: «wb1», «u_limestone», «parking»…). */
  showObject(id: string): void;
  /** Показать маршрут целиком. */
  showRoute(routeId: string): void;
}

const MapFocusContext = createContext<MapFocusApi | null>(null);

export function useMapFocus(): MapFocusApi {
  const api = useContext(MapFocusContext);
  if (!api) throw new Error('useMapFocus() вызван вне <MapFocusProvider>');
  return api;
}

export interface MapFocusState {
  readonly selection: MapSelection;
  readonly setSelection: (selection: MapSelection) => void;
  readonly followId: string | null;
  readonly setFollowId: (visitId: string | null) => void;
  readonly controllerRef: { current: MapController | null };
  readonly onReady: (controller: MapController | null) => void;
  readonly api: MapFocusApi;
}

/** Ссылка на объект генплана по id объекта или pointId. */
export function objectRef(site: SiteDTO, id: string, lang: 'ru' | 'kk' | 'en'): MapObjectRef | null {
  const feature =
    site.features.find((f) => f.id === id) ??
    site.features.find((f) => f.properties.pointId === id && f.geometry.type === 'Polygon' && f.properties.kind !== 'gatehouse') ??
    site.features.find((f) => f.properties.materialId === id && (f.properties.kind === 'stockpile' || f.properties.kind === 'building' || f.properties.kind === 'silo'));
  if (!feature) return null;
  const p = feature.properties;
  return { featureId: feature.id, kind: p.kind, pointId: p.pointId, materialId: p.materialId, lane: p.lane, name: p.name ? p.name[lang] || p.name.ru : '' };
}

export function useMapFocusState(site: SiteDTO, lang: 'ru' | 'kk' | 'en'): MapFocusState {
  const [selection, setSelection] = useState<MapSelection>({ kind: 'none' });
  const [followId, setFollowId] = useState<string | null>(null);
  const controllerRef = useRef<MapController | null>(null);
  const onReady = useCallback((controller: MapController | null) => {
    controllerRef.current = controller;
  }, []);

  const api = useMemo(
    (): MapFocusApi => ({
      showVisit(visitId) {
        setSelection({ kind: 'truck', visitId });
        controllerRef.current?.flyToTruck(visitId);
      },
      showObject(id) {
        const target = objectRef(site, id, lang);
        const at = target ? controllerRef.current?.objectCenter(target.featureId) : null;
        if (!target || !at) return;
        setSelection({ kind: 'object', target, at });
        controllerRef.current?.flyTo(at, 17);
      },
      showRoute(routeId) {
        const controller = controllerRef.current;
        const track = controller?.routeTrack(routeId);
        if (!controller || !track) return;
        setSelection({ kind: 'route', routeId, at: track.origin });
        controller.flyToRoute(routeId);
      },
    }),
    [site, lang],
  );

  return { selection, setSelection, followId, setFollowId, controllerRef, onReady, api };
}

export function MapFocusProvider({ api, children }: { api: MapFocusApi; children: ReactNode }) {
  return <MapFocusContext.Provider value={api}>{children}</MapFocusContext.Provider>;
}
