/**
 * Слои рейса поверх двойника завода — под машинами движка (машина всегда сверху):
 *   маршрут: белая обводка, пройденное серым, оставшееся — цветом бренда; на масштабе завода бледнеет
 *            (там подъездная дорога уже нарисована асфальтом);
 *   путь по территории: обводка, линия бренда и стрелки направления;
 *   цель (весы, место разгрузки, шлагбаум) и своё машино-место — заливка и контур бренда;
 *   «вы здесь» на трассе — мягкий круг под стрелкой машины.
 */
import type { ExpressionSpecification, LayerSpecification } from '@maplibre/maplibre-gl-style-spec';
import { metersToPixels, zoomSteps } from '@/features/map/engine/layers/common';
import type { BaseLayer, MapTheme } from '@/features/map/engine/palette';

export const DRIVER_SOURCE = {
  route: 'drv-route',
  path: 'drv-path',
  target: 'drv-target',
  stall: 'drv-stall',
  me: 'drv-me',
} as const;

/** Первый слой машин движка — слои рейса встают под него. */
export const FIRST_TRUCK_LAYER = 'trucks-cluster';

/** Цвет бренда водителя (DESIGN_DRIVER.md): на карте тот же синий, что у кнопок. */
const BRAND = '#1F5FAE';
const BRAND_DARK_THEME = '#4C8DFF';
const PASSED = '#98A2B3';

interface DriverLayerOptions {
  readonly theme: MapTheme;
  readonly base: BaseLayer;
  readonly lat: number;
}

const isRole = (role: string): ExpressionSpecification => ['==', ['get', 'role'], role];
const isPolygon: ExpressionSpecification = ['==', ['geometry-type'], 'Polygon'];
const isLine: ExpressionSpecification = ['==', ['geometry-type'], 'LineString'];

/** Маршрут на масштабе завода бледнеет: дальше путь показывает линия по территории. */
const ROUTE_FADE = (full: number, faded: number): ExpressionSpecification => zoomSteps(14.5, full, 16, faded);

export function driverLayers({ theme, base, lat }: DriverLayerOptions): LayerSpecification[] {
  const brand = theme === 'dark' && base === 'scheme' ? BRAND_DARK_THEME : BRAND;
  const casing = theme === 'dark' && base === 'scheme' ? '#0B1B2E' : '#FFFFFF';
  const round = { 'line-join': 'round', 'line-cap': 'round' } as const;
  return [
    {
      id: 'drv-route-casing',
      type: 'line',
      source: 'drv-route',
      layout: round,
      paint: { 'line-color': casing, 'line-width': zoomSteps(5, 7, 10, 10, 15, 13), 'line-opacity': ROUTE_FADE(1, 0.2) },
    },
    {
      id: 'drv-route-passed',
      type: 'line',
      source: 'drv-route',
      filter: isRole('passed'),
      layout: round,
      paint: { 'line-color': PASSED, 'line-width': zoomSteps(5, 3.5, 10, 5.5, 15, 8), 'line-opacity': ROUTE_FADE(1, 0.2) },
    },
    {
      id: 'drv-route-ahead',
      type: 'line',
      source: 'drv-route',
      filter: isRole('ahead'),
      layout: round,
      paint: { 'line-color': brand, 'line-width': zoomSteps(5, 4, 10, 6, 15, 9), 'line-opacity': ROUTE_FADE(1, 0.3) },
    },
    {
      id: 'drv-route-arrows',
      type: 'symbol',
      source: 'drv-route',
      filter: isRole('ahead'),
      maxzoom: 15,
      layout: {
        'symbol-placement': 'line',
        'symbol-spacing': zoomSteps(6, 80, 12, 140),
        'icon-image': 'route-arrow',
        'icon-size': zoomSteps(5, 0.6, 10, 0.8, 14, 0.95),
        'icon-rotation-alignment': 'map',
        'icon-allow-overlap': true,
        'icon-ignore-placement': true,
      },
    },
    {
      id: 'drv-stall-fill',
      type: 'fill',
      source: 'drv-stall',
      paint: { 'fill-color': brand, 'fill-opacity': 0.55 },
    },
    {
      id: 'drv-stall-line',
      type: 'line',
      source: 'drv-stall',
      paint: { 'line-color': '#FFFFFF', 'line-width': 2 },
    },
    {
      id: 'drv-target-fill',
      type: 'fill',
      source: 'drv-target',
      filter: isPolygon,
      paint: { 'fill-color': brand, 'fill-opacity': 0.3 },
    },
    {
      id: 'drv-target-outline',
      type: 'line',
      source: 'drv-target',
      filter: isPolygon,
      layout: round,
      paint: { 'line-color': brand, 'line-width': 3 },
    },
    {
      // Шлагбаум и полоса — линии: толще контура, в настоящую ширину.
      id: 'drv-target-line',
      type: 'line',
      source: 'drv-target',
      filter: isLine,
      layout: round,
      paint: { 'line-color': brand, 'line-width': metersToPixels(lat, 1.6, 4, 2) },
    },
    {
      id: 'drv-path-casing',
      type: 'line',
      source: 'drv-path',
      layout: round,
      paint: { 'line-color': casing, 'line-width': metersToPixels(lat, 5, 7, 3) },
    },
    {
      id: 'drv-path-line',
      type: 'line',
      source: 'drv-path',
      layout: round,
      paint: { 'line-color': brand, 'line-width': metersToPixels(lat, 3, 4, 0) },
    },
    {
      id: 'drv-path-arrows',
      type: 'symbol',
      source: 'drv-path',
      layout: {
        'symbol-placement': 'line',
        'symbol-spacing': 36,
        'icon-image': 'route-arrow',
        'icon-size': zoomSteps(15, 0.7, 18, 1.1),
        'icon-rotation-alignment': 'map',
        'icon-pitch-alignment': 'map',
        'icon-allow-overlap': true,
        'icon-ignore-placement': true,
      },
    },
    {
      id: 'drv-me-halo',
      type: 'circle',
      source: 'drv-me',
      maxzoom: 14,
      paint: {
        'circle-radius': zoomSteps(5, 16, 13, 22),
        'circle-color': brand,
        'circle-opacity': 0.16,
        'circle-stroke-color': brand,
        'circle-stroke-opacity': 0.5,
        'circle-stroke-width': 1.5,
        'circle-pitch-alignment': 'map',
      },
    },
  ] as LayerSpecification[];
}
