/**
 * Покрытия территории (снизу вверх): насыпное основание за ограждением, бетонные площадки зон,
 * гравийная стоянка с белой разметкой мест, площадка проверки, места разгрузки, асфальт дорог и полос КПП
 * с разметкой, стоп-линии, ж/д путь, стальные платформы весов, тени от объёмов.
 * Никакой сплошной серой заливки: под основанием — снимок или схема.
 */
import { kindIs, metersToPixels, SOURCE, zoomSteps, type LayerOptions, type MapLayer } from './common';

/** Ширина проезда по графу движения, м (одна полоса с запасом на поворот). */
const DRIVEWAY_WIDTH_M = 5.5;

const roleIs = (role: string) => ['==', ['get', 'role'], role] as ['==', ['get', string], string];

export function groundLayers({ palette, lat }: LayerOptions): MapLayer[] {
  const width = metersToPixels(lat, ['get', 'widthM']);
  return [
    {
      meta: {},
      spec: {
        id: 'site-ground',
        type: 'fill',
        source: SOURCE.site,
        filter: kindIs('fence'),
        paint: { 'fill-pattern': 'tex-gravel', 'fill-opacity': palette.groundOpacity },
      },
    },
    {
      meta: {},
      spec: { id: 'site-zone', type: 'fill', source: SOURCE.site, filter: kindIs('zone'), paint: { 'fill-pattern': 'tex-concrete', 'fill-opacity': 0.95 } },
    },
    {
      meta: {},
      spec: { id: 'site-parking', type: 'fill', source: SOURCE.site, filter: kindIs('parking'), paint: { 'fill-pattern': 'tex-parking' } },
    },
    {
      meta: {},
      spec: {
        id: 'site-stall',
        type: 'fill',
        source: SOURCE.site,
        filter: kindIs('stall'),
        minzoom: 15.5,
        paint: { 'fill-color': palette.stallTaken, 'fill-opacity': ['case', ['boolean', ['feature-state', 'occupied'], false], 0.35, 0] },
      },
    },
    {
      meta: {},
      spec: {
        id: 'site-stall-line',
        type: 'line',
        source: SOURCE.site,
        filter: kindIs('stall'),
        minzoom: 15.5,
        paint: { 'line-color': palette.stallLine, 'line-width': metersToPixels(lat, 0.15, 0.6), 'line-opacity': zoomSteps(15.5, 0.5, 17, 0.9) },
      },
    },
    {
      meta: {},
      spec: {
        id: 'site-hold',
        type: 'fill',
        source: SOURCE.site,
        filter: kindIs('hold_area'),
        paint: { 'fill-pattern': 'tex-hold', 'fill-opacity': ['case', ['>', ['coalesce', ['feature-state', 'count'], 0], 0], 1, 0.8] },
      },
    },
    {
      meta: {},
      spec: { id: 'site-hold-line', type: 'line', source: SOURCE.site, filter: kindIs('hold_area'), paint: { 'line-color': palette.holdLine, 'line-width': 1.6, 'line-dasharray': [2, 1.5] } },
    },
    {
      meta: {},
      spec: {
        id: 'site-bay',
        type: 'fill',
        source: SOURCE.site,
        filter: kindIs('bay'),
        paint: { 'fill-color': ['get', 'color'], 'fill-opacity': ['case', ['boolean', ['feature-state', 'busy'], false], 0.55, 0.22] },
      },
    },
    {
      meta: {},
      spec: { id: 'site-bay-line', type: 'line', source: SOURCE.site, filter: kindIs('bay'), paint: { 'line-color': ['get', 'color'], 'line-width': zoomSteps(15, 1.2, 18, 2.4) } },
    },
    {
      meta: {},
      spec: {
        id: 'site-driveway',
        type: 'line',
        source: SOURCE.siteTwin,
        filter: roleIs('driveway'),
        layout: { 'line-join': 'round', 'line-cap': 'round' },
        paint: { 'line-pattern': 'tex-asphalt', 'line-width': metersToPixels(lat, DRIVEWAY_WIDTH_M) },
      },
    },
    {
      meta: {},
      spec: {
        id: 'site-road-casing',
        type: 'line',
        source: SOURCE.site,
        filter: kindIs('road', 'access_road', 'lane'),
        layout: { 'line-join': 'round', 'line-cap': 'butt' },
        paint: { 'line-color': palette.roadCasing, 'line-width': metersToPixels(lat, ['get', 'widthM'], 1.5, 1.2), 'line-opacity': 0.85 },
      },
    },
    {
      meta: {},
      spec: {
        id: 'site-road',
        type: 'line',
        source: SOURCE.site,
        filter: kindIs('road', 'access_road'),
        layout: { 'line-join': 'round', 'line-cap': 'butt' },
        paint: { 'line-pattern': 'tex-road', 'line-width': width },
      },
    },
    {
      meta: {},
      spec: {
        id: 'site-lane',
        type: 'line',
        source: SOURCE.site,
        filter: kindIs('lane'),
        layout: { 'line-join': 'round', 'line-cap': 'butt' },
        paint: { 'line-pattern': 'tex-lane', 'line-width': width },
      },
    },
    {
      meta: {},
      spec: {
        id: 'site-stopline',
        type: 'line',
        source: SOURCE.siteTwin,
        filter: roleIs('stopline'),
        minzoom: 16,
        paint: { 'line-color': '#F7F7F4', 'line-width': metersToPixels(lat, 0.45, 1) },
      },
    },
    {
      meta: {},
      spec: {
        id: 'site-rail',
        type: 'line',
        source: SOURCE.site,
        filter: kindIs('rail'),
        layout: { 'line-cap': 'butt' },
        paint: { 'line-pattern': 'tex-rail', 'line-width': metersToPixels(lat, 3.6, 1.5) },
      },
    },
    {
      meta: {},
      spec: { id: 'site-weighbridge', type: 'fill', source: SOURCE.site, filter: kindIs('weighbridge'), paint: { 'fill-pattern': 'tex-steel' } },
    },
    {
      meta: {},
      spec: {
        id: 'site-weighbridge-busy',
        type: 'fill',
        source: SOURCE.site,
        filter: kindIs('weighbridge'),
        paint: { 'fill-color': palette.weighbridgeBusy, 'fill-opacity': ['case', ['boolean', ['feature-state', 'busy'], false], 0.5, 0] },
      },
    },
    {
      meta: {},
      spec: { id: 'site-weighbridge-line', type: 'line', source: SOURCE.site, filter: kindIs('weighbridge'), paint: { 'line-color': '#2F353C', 'line-width': zoomSteps(15, 0.8, 18, 1.6) } },
    },
    {
      meta: {},
      spec: {
        id: 'site-shadow',
        type: 'fill',
        source: SOURCE.siteTwin,
        filter: roleIs('shadow'),
        paint: { 'fill-color': palette.shadow, 'fill-opacity': palette.shadowOpacity, 'fill-antialias': false },
      },
    },
  ];
}
