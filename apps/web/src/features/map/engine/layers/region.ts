/**
 * Слои области: зона прибытия, маршруты подвоза (обводка, линия, шевроны направления к заводу),
 * точки отправления — булавки «карьер» / «завод-получатель» с подписью «32 км · обычно 31 мин».
 */
import { FONT_MEDIUM, FONT_REGULAR } from '../palette';
import { kindIs, SOURCE, zoomSteps, type LayerOptions, type MapLayer } from './common';

/** На масштабе завода маршрут бледнеет: подъездная дорога там уже нарисована асфальтом. */
const FADE = (from: number, to: number) => zoomSteps(14, from, 16, to);

export function regionLayers({ palette }: LayerOptions): MapLayer[] {
  return [
    {
      meta: { group: 'geofence' },
      spec: {
        id: 'geofence-fill',
        type: 'fill',
        source: SOURCE.site,
        filter: kindIs('geofence'),
        paint: { 'fill-color': palette.geofence, 'fill-opacity': zoomSteps(10, 0.1, 15, 0.03) },
      },
    },
    {
      meta: { group: 'geofence' },
      spec: {
        id: 'geofence-line',
        type: 'line',
        source: SOURCE.site,
        filter: kindIs('geofence'),
        paint: { 'line-color': palette.geofence, 'line-width': 1.8, 'line-dasharray': [3, 2], 'line-opacity': 0.9 },
      },
    },
    {
      meta: { group: 'routes' },
      spec: {
        id: 'route-casing',
        type: 'line',
        source: SOURCE.routes,
        layout: { 'line-join': 'round', 'line-cap': 'round' },
        paint: { 'line-color': palette.routeCasing, 'line-width': zoomSteps(5, 4, 10, 7, 15, 10), 'line-opacity': FADE(0.95, 0.35) },
      },
    },
    {
      meta: { group: 'routes' },
      spec: {
        id: 'route-line',
        type: 'line',
        source: SOURCE.routes,
        layout: { 'line-join': 'round', 'line-cap': 'round' },
        paint: { 'line-color': palette.route, 'line-width': zoomSteps(5, 2.2, 10, 4, 15, 6), 'line-opacity': FADE(1, 0.35) },
      },
    },
    {
      meta: { group: 'routes' },
      spec: {
        id: 'route-arrows',
        type: 'symbol',
        source: SOURCE.routes,
        maxzoom: 15,
        layout: {
          'symbol-placement': 'line',
          'symbol-spacing': zoomSteps(6, 90, 12, 160),
          'icon-image': 'route-arrow',
          'icon-size': zoomSteps(5, 0.55, 10, 0.75, 14, 0.9),
          'icon-rotation-alignment': 'map',
          'icon-allow-overlap': true,
          'icon-ignore-placement': true,
        },
      },
    },
    {
      meta: { group: 'routes' },
      spec: {
        id: 'route-selected-casing',
        type: 'line',
        source: SOURCE.routes,
        filter: ['==', ['get', 'id'], ''],
        layout: { 'line-join': 'round', 'line-cap': 'round' },
        paint: { 'line-color': palette.routeCasing, 'line-width': zoomSteps(5, 8, 10, 11, 15, 15) },
      },
    },
    {
      meta: { group: 'routes' },
      spec: {
        id: 'route-selected',
        type: 'line',
        source: SOURCE.routes,
        filter: ['==', ['get', 'id'], ''],
        layout: { 'line-join': 'round', 'line-cap': 'round' },
        paint: { 'line-color': palette.routeSelected, 'line-width': zoomSteps(5, 4.5, 10, 7, 15, 10) },
      },
    },
  ];
}

/** Булавки отправления — поверх генплана и подписей (чтобы не прятались под зоной прибытия). */
export function originLayers({ palette }: LayerOptions): MapLayer[] {
  return [
    {
      meta: { group: 'routes' },
      spec: {
        id: 'origin-pin',
        type: 'symbol',
        source: SOURCE.origins,
        layout: {
          'icon-image': ['concat', 'pin-', ['get', 'kind']],
          'icon-anchor': 'bottom',
          'icon-size': zoomSteps(5, 0.72, 10, 0.95),
          'icon-allow-overlap': true,
          'icon-ignore-placement': true,
        },
      },
    },
    {
      meta: { group: 'routes', label: true },
      spec: {
        id: 'origin-label',
        type: 'symbol',
        source: SOURCE.origins,
        minzoom: 6,
        layout: {
          'text-field': ['format', ['get', 'name'], { 'font-scale': 1 }, '\n', {}, ['get', 'facts'], { 'font-scale': 0.85, 'text-font': ['literal', FONT_REGULAR] }],
          'text-font': FONT_MEDIUM,
          'text-size': 12.5,
          // Под булавкой; если место занято (кластер машин, другая подпись) — под ней со сдвигом вбок,
          // справа, слева или над ней. Смещения в em от точки (низ булавки 30×38 px).
          'text-variable-anchor-offset': [
            'top',
            [0, 0.35],
            'top-left',
            [-0.6, 0.35],
            'top-right',
            [0.6, 0.35],
            'left',
            [1.4, -1.5],
            'right',
            [-1.4, -1.5],
            'bottom',
            [0, -3.2],
          ],
          'text-max-width': 14,
        },
        paint: { 'text-color': palette.text, 'text-halo-color': palette.halo, 'text-halo-width': 1.6 },
      },
    },
  ];
}
