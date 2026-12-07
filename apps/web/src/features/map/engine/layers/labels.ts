/**
 * Подписи генплана: зона прибытия, функциональные зоны, объекты, надписи полос КПП (нанесены на асфальт —
 * лежат на земле и в 3D), живые подписи (весы, стоянка, КПП, проверка) и название завода на мелком масштабе.
 */
import { FONT_ITALIC, FONT_MEDIUM, FONT_REGULAR } from '../palette';
import { kindIs, SOURCE, zoomSteps, type LayerOptions, type MapLayer } from './common';

export function labelLayers({ palette }: LayerOptions): MapLayer[] {
  const text = { 'text-color': palette.text, 'text-halo-color': palette.halo, 'text-halo-width': 1.6 };
  return [
    {
      meta: { group: 'geofence', label: true },
      spec: {
        id: 'geofence-label',
        type: 'symbol',
        source: SOURCE.site,
        filter: kindIs('geofence'),
        minzoom: 12.5,
        maxzoom: 16,
        layout: { 'symbol-placement': 'line', 'symbol-spacing': 420, 'text-field': ['get', 'name'], 'text-font': FONT_MEDIUM, 'text-size': 12, 'text-keep-upright': true },
        paint: { ...text, 'text-color': palette.geofence },
      },
    },
    {
      meta: { label: true },
      spec: {
        id: 'site-zone-label',
        type: 'symbol',
        source: SOURCE.site,
        filter: kindIs('zone'),
        minzoom: 15.6,
        layout: { 'text-field': ['get', 'name'], 'text-font': FONT_ITALIC, 'text-size': 12, 'text-letter-spacing': 0.04, 'text-transform': 'uppercase', 'symbol-sort-key': 3 },
        paint: { ...text, 'text-color': palette.textMuted },
      },
    },
    // Крупные объекты (печь, мельницы, силосы, стоянка) подписаны уже на обзоре всего завода, мелкие — ближе.
    {
      meta: { label: true },
      spec: {
        id: 'site-object-label-major',
        type: 'symbol',
        source: SOURCE.site,
        filter: ['all', kindIs('building', 'silo', 'stockpile'), ['get', 'major'], ['!=', ['get', 'name'], '']],
        minzoom: 15,
        maxzoom: 16.3,
        layout: {
          'text-field': ['get', 'name'],
          'text-font': FONT_MEDIUM,
          'text-size': zoomSteps(15, 11.5, 16.3, 12.5),
          'text-max-width': 8,
          'text-padding': 4,
        },
        paint: text,
      },
    },
    {
      meta: { label: true },
      spec: {
        id: 'site-object-label',
        type: 'symbol',
        source: SOURCE.site,
        filter: ['all', kindIs('building', 'silo', 'stockpile', 'bay', 'hold_area'), ['!=', ['get', 'name'], '']],
        minzoom: 16.3,
        layout: {
          'text-field': ['get', 'name'],
          'text-font': FONT_REGULAR,
          'text-size': zoomSteps(16.3, 11.5, 18, 13.5),
          'text-max-width': 8,
          'symbol-sort-key': ['case', ['get', 'major'], 1, 2],
          'text-padding': 3,
        },
        paint: text,
      },
    },
    {
      meta: { label: true },
      spec: {
        id: 'site-lane-label',
        type: 'symbol',
        source: SOURCE.siteLabels,
        minzoom: 17.2,
        layout: {
          'text-field': ['get', 'name'],
          'text-font': FONT_MEDIUM,
          'text-size': zoomSteps(17.2, 9, 19, 14),
          'text-rotate': ['get', 'rotate'],
          'text-rotation-alignment': 'map',
          'text-pitch-alignment': 'map',
          'text-allow-overlap': true,
        },
        paint: { 'text-color': '#FFFFFF', 'text-halo-color': 'rgba(30, 32, 36, 0.6)', 'text-halo-width': 0.8 },
      },
    },
    {
      meta: { label: true },
      spec: {
        id: 'site-live-label',
        type: 'symbol',
        source: SOURCE.siteLive,
        filter: ['!=', ['get', 'role'], 'name'],
        minzoom: 14.8,
        layout: {
          'text-field': ['get', 'text'],
          'text-font': FONT_MEDIUM,
          'text-size': zoomSteps(14.8, 12, 18, 14.5),
          'text-anchor': ['get', 'anchor'],
          'text-offset': [0, 0],
          'text-max-width': 12,
          'symbol-sort-key': 0,
          'text-padding': 2,
        },
        paint: { ...text, 'text-color': ['get', 'color'], 'text-halo-width': 2 },
      },
    },
    {
      meta: {},
      spec: {
        id: 'site-name',
        type: 'symbol',
        source: SOURCE.siteLive,
        filter: ['==', ['get', 'role'], 'name'],
        maxzoom: 14.5,
        layout: { 'text-field': ['get', 'text'], 'text-font': FONT_MEDIUM, 'text-size': zoomSteps(8, 12.5, 14, 15.5), 'text-anchor': 'top', 'text-offset': [0, 0.8] },
        paint: { ...text, 'text-halo-width': 2 },
      },
    },
    {
      meta: {},
      spec: {
        id: 'site-name-dot',
        type: 'circle',
        source: SOURCE.siteLive,
        filter: ['==', ['get', 'role'], 'name'],
        maxzoom: 13,
        paint: { 'circle-radius': 7, 'circle-color': '#F2A900', 'circle-stroke-color': '#0B1B2E', 'circle-stroke-width': 2.5 },
      },
    },
  ];
}
