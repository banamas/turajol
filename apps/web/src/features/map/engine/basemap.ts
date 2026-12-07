/**
 * Подложка карты. Два режима:
 *   «Схема»   — векторная OpenStreetMap (Protomaps) из локального файла, работает без интернета;
 *   «Спутник» — снимок Esri World Imagery, а поверх него из того же локального файла только дороги
 *               (тонкие светлые линии), границы и подписи (белые с тёмным ореолом) — как «гибрид» в навигаторах.
 */
import type { LayerSpecification, SourceSpecification } from '@maplibre/maplibre-gl-style-spec';
import { layers as basemapLayers, namedFlavor } from '@protomaps/basemaps';
import type { MapTheme } from './palette';

/** Охват локального файла подложки (OSM 2026-11-24, z0–14): за его пределами плитки не запрашиваем. */
export const BASEMAP_BOUNDS: [number, number, number, number] = [71.8, 46.6, 75.4, 50.3];
const BASEMAP_MAX_ZOOM = 14;

export const SATELLITE_TILES = 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}';
export const SATELLITE_ATTRIBUTION = 'Esri, Maxar, Earthstar Geographics';
/**
 * Глубже z17 у Esri над степью снимков нет (плитка «Map data not yet available»): дальше MapLibre
 * сам увеличивает плитки z17 — снимок мягче, но без серых заглушек.
 */
const SATELLITE_MAX_ZOOM = 17;

export function basemapSource(origin: string): SourceSpecification {
  return {
    type: 'vector',
    tiles: [`pmtiles://${origin}/map/region.pmtiles/{z}/{x}/{y}`],
    minzoom: 0,
    maxzoom: BASEMAP_MAX_ZOOM,
    bounds: BASEMAP_BOUNDS,
  };
}

export function satelliteSource(): SourceSpecification {
  return { type: 'raster', tiles: [SATELLITE_TILES], tileSize: 256, maxzoom: SATELLITE_MAX_ZOOM };
}

/** Векторная схема целиком. */
export function schemeLayers(source: string, theme: MapTheme, lang: 'ru' | 'en'): LayerSpecification[] {
  return basemapLayers(source, namedFlavor(theme), { lang });
}

type Paint = Record<string, unknown>;

/**
 * Умножить ширину линии на k. Ширины Protomaps — выражения interpolate по масштабу; «zoom» можно
 * использовать только на верхнем уровне выражения, поэтому умножаем значения в узлах, а не всё выражение.
 */
export function scaleWidth(value: unknown, k: number): unknown {
  if (typeof value === 'number') return value * k;
  if (Array.isArray(value) && value[0] === 'interpolate') {
    return value.map((item, i) => (i >= 4 && i % 2 === 0 ? scaleWidth(item, k) : item));
  }
  return value;
}

/** Какие дороги оставить на снимке и как их нарисовать: цвет и доля исходной ширины. */
function roadStyle(id: string): { color: string; k: number } | null {
  if (id.includes('casing') || id.includes('tunnels') || id.includes('runway') || id.includes('taxiway') || id === 'roads_pier') return null;
  if (id.endsWith('highway')) return { color: 'rgba(255, 226, 150, 0.85)', k: 0.42 };
  if (id.endsWith('major')) return { color: 'rgba(255, 255, 255, 0.72)', k: 0.38 };
  if (id === 'roads_rail') return { color: 'rgba(230, 230, 230, 0.6)', k: 1 };
  if (id.startsWith('roads_')) return { color: 'rgba(255, 255, 255, 0.45)', k: 0.35 };
  return null;
}

const LABEL_LAYERS = new Set(['places_country', 'places_region', 'places_locality', 'places_subplace', 'roads_labels_major', 'roads_labels_minor', 'water_label_lakes', 'water_waterway_label', 'roads_shields']);

function relabel(layer: LayerSpecification): LayerSpecification {
  if (layer.type !== 'symbol' || layer.id === 'roads_shields') return layer;
  const muted = layer.id === 'places_region' || layer.id === 'places_country' || layer.id.startsWith('roads_labels');
  const water = layer.id.startsWith('water');
  const paint: Paint = {
    ...(layer.paint as Paint | undefined),
    'text-color': water ? '#CFE6FF' : muted ? '#E9EDF1' : '#FFFFFF',
    'text-halo-color': 'rgba(5, 12, 20, 0.85)',
    'text-halo-width': 1.4,
    'text-halo-blur': 0.4,
  };
  return { ...layer, paint } as LayerSpecification;
}

/** Слои «гибрида»: снимок, затем дороги и подписи OSM, перекрашенные для снимка. */
export function imageryLayers(source: string, satellite: string, lang: 'ru' | 'en'): LayerSpecification[] {
  const vector = basemapLayers(source, namedFlavor('dark'), { lang });
  const out: LayerSpecification[] = [
    { id: 'background', type: 'background', paint: { 'background-color': '#6F7563' } },
    {
      id: 'satellite',
      type: 'raster',
      source: satellite,
      paint: { 'raster-fade-duration': 150, 'raster-saturation': -0.18, 'raster-contrast': 0.06 },
    },
  ];
  for (const layer of vector) {
    if (layer.type === 'line') {
      if (layer.id.startsWith('boundaries')) {
        out.push({ ...layer, paint: { ...(layer.paint as Paint), 'line-color': 'rgba(255,255,255,0.55)' } } as LayerSpecification);
        continue;
      }
      const road = roadStyle(layer.id);
      if (!road) continue;
      const paint = layer.paint as Paint | undefined;
      out.push({ ...layer, paint: { ...paint, 'line-color': road.color, 'line-width': scaleWidth(paint?.['line-width'] ?? 1, road.k) } } as LayerSpecification);
    } else if (layer.type === 'symbol' && LABEL_LAYERS.has(layer.id)) {
      out.push(relabel(layer));
    }
  }
  return out;
}
