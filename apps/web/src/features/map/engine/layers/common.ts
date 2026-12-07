/**
 * Общее для слоёв карты: источники, группы переключателя «Слои», помощники выражений.
 * Ширины дорог и полос — в настоящих метрах: ширина в пикселях считается от масштаба
 * (экспонента по основанию 2 — ровно как растут метры в пикселе), но не тоньше minPx.
 */
import type { ExpressionSpecification, LayerSpecification } from '@maplibre/maplibre-gl-style-spec';
import { metersPerPixel } from '../../geo/geodesy';
import type { BaseLayer, SitePalette } from '../palette';

export const SOURCE = {
  basemap: 'pm',
  satellite: 'satellite',
  site: 'site',
  siteLabels: 'site-labels',
  siteLive: 'site-live',
  /** Производные плоские объекты: тени, стоп-линии. */
  siteTwin: 'site-twin',
  /** Объёмы для 3D и «крыш» в 2D. */
  site3d: 'site-3d',
  routes: 'routes',
  origins: 'origins',
  trucks: 'trucks',
} as const;

/** Группы слоёв для переключателя «Слои». */
export type OverlayGroup = 'routes' | 'trucks' | 'geofence' | 'buildings3d' | 'labels';

export interface LayerMeta {
  readonly group?: OverlayGroup;
  /** Слой подписей — прячется переключателем «Подписи». */
  readonly label?: boolean;
  /** Плоские «крыши» — прячутся, когда включено 3D. */
  readonly flat?: boolean;
}

export interface MapLayer {
  readonly spec: LayerSpecification;
  readonly meta: LayerMeta;
}

export interface LayerOptions {
  readonly palette: SitePalette;
  /** Широта завода — для перевода метров в пиксели. */
  readonly lat: number;
  readonly base: BaseLayer;
}

export const kindIs = (...kinds: string[]): ExpressionSpecification =>
  kinds.length === 1 ? ['==', ['get', 'kind'], kinds[0]!] : ['in', ['get', 'kind'], ['literal', kinds]];

export const zoomSteps = (...stops: number[]): ExpressionSpecification => ['interpolate', ['linear'], ['zoom'], ...stops] as ExpressionSpecification;

/** Ширина линии в пикселях для ширины в метрах (число или выражение от свойства) плюс extraPx. */
export function metersToPixels(lat: number, meters: ExpressionSpecification | number, minPx = 1, extraPx = 0): ExpressionSpecification {
  const at = (zoom: number): ExpressionSpecification => ['+', ['max', minPx, ['*', meters, 1 / metersPerPixel(lat, zoom)]], extraPx];
  return ['interpolate', ['exponential', 2], ['zoom'], 13, at(13), 22, at(22)];
}
