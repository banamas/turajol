/**
 * Машины на карте.
 *
 *   Область (мельче TRUCK_SHAPE_ZOOM): стрелка курса цвета состояния; где машин много (у завода) —
 *   кружок-кластер с числом, цвет — по самому важному состоянию внутри.
 *   Завод: грузовик сверху по виду машины (самосвал, цементовоз…) в НАСТОЯЩУЮ величину на крупном масштабе
 *   (размер из метров в пикселе), на мелком — не меньше читаемого; лежит на земле и в 3D.
 *   Под машиной — рамка цвета состояния (DATA_PRINCIPLES §4), у выбранной — широкая янтарная.
 *   Номера — табличками на крупном масштабе; у выбранной машины номер виден всегда.
 */
import type { ExpressionSpecification, FilterSpecification } from '@maplibre/maplibre-gl-style-spec';
import { metersPerPixel } from '../../geo/geodesy';
import { CLUSTER_RADII } from '../icons';
import { FONT_MEDIUM } from '../palette';
import { RING_PX_PER_M, VEHICLE_LODS, type VehicleLod } from '../vehicles';
import { SOURCE, zoomSteps, type LayerOptions, type MapLayer } from './common';

/** Мельче этого масштаба — стрелка, крупнее — силуэт грузовика. */
export const TRUCK_SHAPE_ZOOM = 13.5;
/** С этого масштаба — подробная картинка машины. */
const HI_DETAIL_ZOOM = 17.6;
/** Кластеры — только на обзоре области. */
export const CLUSTER_MAX_ZOOM = 11;
/** Опорная длина автопоезда, м — по ней задан «читаемый минимум» на мелком масштабе. */
const REFERENCE_LENGTH_M = 16.5;
/** Читаемый минимум длины автопоезда на экране, px, по масштабу: дальше — настоящая величина. */
const MIN_LENGTH_PX: readonly [number, number][] = [
  [TRUCK_SHAPE_ZOOM, 15],
  [15, 22],
  [16, 28],
];

const NOT_CLUSTER: ExpressionSpecification = ['!', ['has', 'point_count']];

/**
 * CSS-пикселей на метр машины по масштабу: читаемый минимум, а с того масштаба, где настоящая величина
 * его догоняет, — ровно настоящая (интерполяция по основанию 2 между узлами даёт точный масштаб).
 */
export function truckPxPerMeterStops(lat: number): [number, number][] {
  const truePx = (zoom: number) => 1 / metersPerPixel(lat, zoom);
  const stops: [number, number][] = [];
  for (const [zoom, px] of MIN_LENGTH_PX) {
    const min = px / REFERENCE_LENGTH_M;
    if (truePx(zoom) >= min) break;
    stops.push([zoom, min]);
  }
  const last = stops[stops.length - 1];
  // Масштаб, на котором настоящая величина равна последнему минимуму.
  const catchUp = last ? Math.log2(last[1] * metersPerPixel(lat, 0)) : TRUCK_SHAPE_ZOOM;
  stops.push([Math.max(catchUp, (last?.[0] ?? TRUCK_SHAPE_ZOOM) + 0.01), truePx(Math.max(catchUp, (last?.[0] ?? TRUCK_SHAPE_ZOOM) + 0.01))]);
  stops.push([22, truePx(22)]);
  return stops;
}

/** icon-size для картинки с pxPerMeter CSS-пикселей на метр при размере 1. */
function sizeExpression(lat: number, pxPerMeter: number): ExpressionSpecification {
  const flat = truckPxPerMeterStops(lat).flatMap(([zoom, px]) => [zoom, px / pxPerMeter]);
  return ['interpolate', ['exponential', 2], ['zoom'], ...flat] as ExpressionSpecification;
}

function vehicleLayer(id: string, lod: VehicleLod, lat: number, opacity: ExpressionSpecification, zooms: { minzoom?: number; maxzoom?: number }): MapLayer {
  const { texelsPerM, pixelRatio } = VEHICLE_LODS[lod];
  return {
    meta: { group: 'trucks' },
    spec: {
      id,
      type: 'symbol',
      source: SOURCE.trucks,
      filter: NOT_CLUSTER,
      ...zooms,
      layout: {
        'icon-image': ['concat', `veh-${lod}-`, ['get', 'kind'], '-', ['to-string', ['get', 'variant']]],
        'icon-size': sizeExpression(lat, texelsPerM / pixelRatio),
        'icon-rotate': ['get', 'heading'],
        'icon-rotation-alignment': 'map',
        'icon-pitch-alignment': 'map',
        'icon-allow-overlap': true,
        'icon-ignore-placement': true,
        'symbol-sort-key': ['get', 'rank'],
        'symbol-z-order': 'source',
      },
      paint: { 'icon-opacity': opacity },
    },
  };
}

/** Тон по рангу (TRUCK_TONE_RANK) — у кластера ранг самой важной машины внутри (clusterProperties). */
const RANK_TONE: ExpressionSpecification = ['match', ['get', 'rank'], 5, 'action', 4, 'attention', 3, 'process', 2, 'done', 'wait'];

/** Радиус кружка по числу машин — те же ступени, что у значков cluster-* (icons.ts CLUSTER_RADII). */
const CLUSTER_RADIUS: ExpressionSpecification = [
  'step',
  ['get', 'point_count'],
  CLUSTER_RADII[0],
  5,
  CLUSTER_RADII[1],
  15,
  CLUSTER_RADII[2],
  40,
  CLUSTER_RADII[3],
];

/**
 * Кластер — символ (кружок-значок и число), а не слой circle: он участвует в расстановке подписей.
 * Сам виден всегда (allow-overlap), но занимает место — подписи карьеров и заводов под ним
 * переставляются сбоку или сверху от булавки (origin-label), а не прячутся под кружком.
 */
function clusterLayers(): MapLayer[] {
  return [
    {
      meta: { group: 'trucks' },
      spec: {
        id: CLUSTER_LAYER,
        type: 'symbol',
        source: SOURCE.trucks,
        filter: ['has', 'point_count'],
        layout: {
          'icon-image': ['concat', 'cluster-', RANK_TONE, '-', ['to-string', CLUSTER_RADIUS]],
          'icon-allow-overlap': true,
          'icon-ignore-placement': false,
          'text-field': ['get', 'point_count_abbreviated'],
          'text-font': FONT_MEDIUM,
          'text-size': 13,
          'text-allow-overlap': true,
          'text-ignore-placement': false,
        },
        paint: { 'text-color': '#FFFFFF' },
      },
    },
  ];
}

export function truckLayers({ palette, lat }: LayerOptions): MapLayer[] {
  const opacity: ExpressionSpecification = ['case', ['get', 'estimated'], 0.55, 1];
  const selected: FilterSpecification = ['==', ['get', 'id'], ''];
  return [
    ...clusterLayers(),
    {
      meta: { group: 'trucks' },
      spec: {
        id: 'trucks-selected-halo',
        type: 'circle',
        source: SOURCE.trucks,
        filter: selected,
        maxzoom: TRUCK_SHAPE_ZOOM,
        paint: {
          'circle-radius': zoomSteps(6, 15, 13, 18),
          'circle-color': palette.selection,
          'circle-opacity': 0.3,
          'circle-stroke-color': palette.selection,
          'circle-stroke-width': 3,
        },
      },
    },
    {
      meta: { group: 'trucks' },
      spec: {
        id: 'trucks-arrow',
        type: 'symbol',
        source: SOURCE.trucks,
        filter: NOT_CLUSTER,
        maxzoom: TRUCK_SHAPE_ZOOM,
        layout: {
          'icon-image': ['concat', 'arrow-', ['get', 'tone']],
          'icon-size': zoomSteps(5, 0.62, 12, 0.85),
          'icon-rotate': ['get', 'heading'],
          'icon-rotation-alignment': 'map',
          'icon-allow-overlap': true,
          'icon-ignore-placement': true,
          'symbol-sort-key': ['get', 'rank'],
          'symbol-z-order': 'source',
        },
        paint: { 'icon-opacity': opacity },
      },
    },
    {
      meta: { group: 'trucks' },
      spec: {
        id: 'trucks-ring',
        type: 'symbol',
        source: SOURCE.trucks,
        filter: NOT_CLUSTER,
        minzoom: TRUCK_SHAPE_ZOOM,
        layout: {
          'icon-image': ['concat', 'ring-', ['get', 'kind'], '-', ['get', 'tone']],
          'icon-size': sizeExpression(lat, RING_PX_PER_M),
          'icon-rotate': ['get', 'heading'],
          'icon-rotation-alignment': 'map',
          'icon-pitch-alignment': 'map',
          'icon-allow-overlap': true,
          'icon-ignore-placement': true,
          'symbol-sort-key': ['get', 'rank'],
          'symbol-z-order': 'source',
        },
        paint: { 'icon-opacity': opacity },
      },
    },
    {
      meta: { group: 'trucks' },
      spec: {
        id: 'trucks-ring-selected',
        type: 'symbol',
        source: SOURCE.trucks,
        filter: selected,
        minzoom: TRUCK_SHAPE_ZOOM,
        layout: {
          'icon-image': ['concat', 'ring-', ['get', 'kind'], '-selected'],
          'icon-size': sizeExpression(lat, RING_PX_PER_M),
          'icon-rotate': ['get', 'heading'],
          'icon-rotation-alignment': 'map',
          'icon-pitch-alignment': 'map',
          'icon-allow-overlap': true,
          'icon-ignore-placement': true,
        },
      },
    },
    vehicleLayer('trucks-lo', 'lo', lat, opacity, { minzoom: TRUCK_SHAPE_ZOOM, maxzoom: HI_DETAIL_ZOOM }),
    vehicleLayer('trucks-hi', 'hi', lat, opacity, { minzoom: HI_DETAIL_ZOOM }),
    {
      meta: { group: 'trucks' },
      spec: {
        id: 'trucks-badge',
        type: 'symbol',
        source: SOURCE.trucks,
        filter: ['all', NOT_CLUSTER, ['in', ['get', 'tone'], ['literal', ['action', 'attention']]]],
        layout: {
          'icon-image': ['concat', 'badge-', ['get', 'tone']],
          'icon-size': zoomSteps(6, 0.8, 14, 0.95, 18, 1.15),
          'icon-offset': [11, -11],
          'icon-allow-overlap': true,
          'icon-ignore-placement': true,
        },
      },
    },
    {
      meta: { group: 'trucks', label: true },
      spec: {
        id: 'trucks-label',
        type: 'symbol',
        source: SOURCE.trucks,
        filter: NOT_CLUSTER,
        minzoom: 16.8,
        layout: {
          'text-field': ['get', 'plate'],
          'text-font': FONT_MEDIUM,
          'text-size': zoomSteps(16.8, 10.5, 19, 13),
          'text-anchor': 'top',
          'text-offset': [0, 1.2],
          'text-padding': 2,
          'icon-image': 'plate-bg',
          'icon-text-fit': 'both',
          'symbol-sort-key': ['-', 10, ['get', 'rank']],
        },
        paint: { 'text-color': '#111820' },
      },
    },
    {
      meta: { group: 'trucks' },
      spec: {
        id: 'trucks-label-selected',
        type: 'symbol',
        source: SOURCE.trucks,
        filter: selected,
        minzoom: TRUCK_SHAPE_ZOOM - 4,
        layout: {
          'text-field': ['get', 'plate'],
          'text-font': FONT_MEDIUM,
          'text-size': 13.5,
          'text-anchor': 'top',
          'text-offset': [0, 1.5],
          'icon-image': 'plate-bg',
          'icon-text-fit': 'both',
          'text-allow-overlap': true,
          'text-ignore-placement': true,
          'icon-allow-overlap': true,
          'icon-ignore-placement': true,
        },
        paint: { 'text-color': '#111820' },
      },
    },
  ];
}

/** Слои, по которым щёлкают машину (сверху вниз по важности). */
export const TRUCK_CLICK_LAYERS = ['trucks-hi', 'trucks-lo', 'trucks-ring', 'trucks-arrow'] as const;
export const CLUSTER_LAYER = 'trucks-cluster';
/** Слои, фильтр которых зависит от выбранной машины. */
export const SELECTED_TRUCK_LAYERS = ['trucks-selected-halo', 'trucks-ring-selected', 'trucks-label-selected'] as const;
