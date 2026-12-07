/**
 * Наши слои поверх подложки. Порядок в массиве = порядок отрисовки (снизу вверх):
 * зона прибытия и маршруты → покрытия территории и тени → объёмы → подписи → точки отправления → машины.
 */
import type { LayerOptions, MapLayer } from './common';
import { groundLayers } from './ground';
import { labelLayers } from './labels';
import { originLayers, regionLayers } from './region';
import { structureLayers } from './structures';
import { truckLayers } from './trucks';

export { SOURCE, type LayerMeta, type LayerOptions, type MapLayer, type OverlayGroup } from './common';
export { CLUSTER_LAYER, CLUSTER_MAX_ZOOM, SELECTED_TRUCK_LAYERS, TRUCK_CLICK_LAYERS, TRUCK_SHAPE_ZOOM, truckPxPerMeterStops } from './trucks';

export function overlayLayers(options: LayerOptions): MapLayer[] {
  return [
    ...regionLayers(options),
    ...groundLayers(options),
    ...structureLayers(options),
    ...labelLayers(options),
    ...originLayers(options),
    ...truckLayers(options),
  ];
}

export const ROUTE_LAYERS = ['route-line', 'route-selected', 'origin-pin', 'origin-label'] as const;
export const OBJECT_LAYERS = [
  'site-weighbridge',
  'site-bay',
  'site-parking',
  'site-stall',
  'site-hold',
  'site-roof',
  'site-3d',
  'site-barrier',
  'site-camera',
  'site-live-label',
] as const;
export const SELECTED_ROUTE_LAYERS = ['route-selected-casing', 'route-selected'] as const;
