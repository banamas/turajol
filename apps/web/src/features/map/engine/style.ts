/**
 * Полный стиль карты: подложка (схема OSM из локального файла или «гибрид» — снимок + дороги и подписи OSM),
 * поверх — наши слои. Свет для 3D — с юго-юго-запада, как тени на земле (twin.ts), небо у горизонта
 * для наклонного вида. Шрифты, значки подложки и плитки схемы — с сервера завода; снаружи — только снимок.
 */
import type { LightSpecification, SkySpecification, SourceSpecification, StyleSpecification } from '@maplibre/maplibre-gl-style-spec';
import type { FeatureCollection } from 'geojson';
import { basemapSource, imageryLayers, satelliteSource, schemeLayers } from './basemap';
import { overlayLayers, SOURCE, type MapLayer, type OverlayGroup } from './layers';
import { sitePalette, type BaseLayer, type MapTheme } from './palette';
import { CLUSTER_MAX_ZOOM } from './layers/trucks';
import { SUN_AZIMUTH_DEG } from './twin';

export { BASEMAP_BOUNDS, SATELLITE_ATTRIBUTION, SATELLITE_TILES } from './basemap';
export type { BaseLayer } from './palette';
export type OverlayToggles = Readonly<Record<OverlayGroup, boolean>>;

export interface StyleData {
  readonly site: FeatureCollection;
  readonly siteLabels: FeatureCollection;
  readonly siteLive: FeatureCollection;
  readonly siteTwin: FeatureCollection;
  readonly site3d: FeatureCollection;
  readonly routes: FeatureCollection;
  readonly origins: FeatureCollection;
  readonly trucks: FeatureCollection;
}

export interface StyleInput {
  readonly origin: string;
  readonly theme: MapTheme;
  /** Язык подписей подложки (названия OSM): ru для русского и казахского интерфейса, en — для английского. */
  readonly labelLang: 'ru' | 'en';
  readonly base: BaseLayer;
  readonly overlays: OverlayToggles;
  /** Широта завода — для ширины дорог в метрах. */
  readonly lat: number;
  readonly data: StyleData;
}

export function isLayerVisible(layer: MapLayer, overlays: OverlayToggles): boolean {
  if (layer.meta.group && !overlays[layer.meta.group]) return false;
  if (layer.meta.label && !overlays.labels) return false;
  if (layer.meta.flat && overlays.buildings3d) return false;
  return true;
}

function withVisibility(layer: MapLayer, overlays: OverlayToggles) {
  const visible = isLayerVisible(layer, overlays);
  const spec = layer.spec;
  if (spec.type === 'background') return spec;
  return { ...spec, layout: { ...spec.layout, visibility: visible ? 'visible' : 'none' } } as typeof spec;
}

/** Мягкий свет: солнце на юго-юго-западе, ≈60° над горизонтом — объёмы читаются, крыши не пересвечены. */
const LIGHT: LightSpecification = { anchor: 'map', position: [1.2, SUN_AZIMUTH_DEG, 32], color: '#FFFFFF', intensity: 0.38 };

function sky(base: BaseLayer, theme: MapTheme): SkySpecification {
  if (theme === 'dark' && base === 'scheme') return { 'sky-color': '#0B1B2E', 'horizon-color': '#1C3350', 'fog-color': '#13243A', 'sky-horizon-blend': 0.6, 'horizon-fog-blend': 0.6, 'fog-ground-blend': 0.8 };
  return { 'sky-color': '#9CC3E6', 'horizon-color': '#E4EDF4', 'fog-color': '#DCE6EE', 'sky-horizon-blend': 0.55, 'horizon-fog-blend': 0.6, 'fog-ground-blend': 0.85 };
}

export function buildStyle(input: StyleInput): StyleSpecification {
  const { origin, theme, data, base } = input;
  const geojson = (fc: FeatureCollection, promoteId?: string): SourceSpecification =>
    promoteId ? { type: 'geojson', data: fc, promoteId } : { type: 'geojson', data: fc };

  const sources: Record<string, SourceSpecification> = {
    [SOURCE.basemap]: basemapSource(origin),
    [SOURCE.site]: geojson(data.site, 'fid'),
    [SOURCE.siteLabels]: geojson(data.siteLabels),
    [SOURCE.siteLive]: geojson(data.siteLive),
    [SOURCE.siteTwin]: geojson(data.siteTwin),
    [SOURCE.site3d]: geojson(data.site3d),
    [SOURCE.routes]: geojson(data.routes),
    [SOURCE.origins]: geojson(data.origins),
    // Кластеры только на обзоре области: на заводе каждая машина — на своём месте.
    [SOURCE.trucks]: {
      type: 'geojson',
      data: data.trucks,
      cluster: true,
      clusterMaxZoom: CLUSTER_MAX_ZOOM,
      clusterRadius: 42,
      clusterProperties: { rank: ['max', ['get', 'rank']] },
    },
  };

  let baseLayers;
  if (base === 'satellite') {
    sources[SOURCE.satellite] = satelliteSource();
    baseLayers = imageryLayers(SOURCE.basemap, SOURCE.satellite, input.labelLang);
  } else {
    baseLayers = schemeLayers(SOURCE.basemap, theme, input.labelLang);
  }

  const ours = overlayLayers({ palette: sitePalette(theme, base), lat: input.lat, base }).map((layer) => withVisibility(layer, input.overlays));
  return {
    version: 8,
    glyphs: `${origin}/map/fonts/{fontstack}/{range}.pbf`,
    sprite: `${origin}/map/sprites/${theme}`,
    light: LIGHT,
    sky: sky(base, theme),
    sources,
    layers: [...baseLayers, ...ours],
  };
}
