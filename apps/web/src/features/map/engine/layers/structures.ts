/**
 * Объёмы площадки (источник site-3d, см. twin.ts): в 3D — fill-extrusion в настоящих цветах материалов,
 * в 2D — те же части плоскими «крышами» (верхние поверх нижних). Затем ограждение, шлагбаумы, камера.
 */
import { STATE_COLORS } from '../palette';
import { kindIs, SOURCE, zoomSteps, type LayerOptions, type MapLayer } from './common';

/** Опущенная стрела шлагбаума — белая (на асфальте видна и на снимке, и на схеме). */
const BOOM_COLOR = '#F1F4F8';

export function structureLayers({ palette }: LayerOptions): MapLayer[] {
  return [
    {
      meta: { flat: true },
      spec: {
        id: 'site-roof',
        type: 'fill',
        source: SOURCE.site3d,
        layout: { 'fill-sort-key': ['get', 'height'] },
        paint: { 'fill-color': ['get', 'color'] },
      },
    },
    {
      meta: { flat: true },
      spec: {
        id: 'site-roof-line',
        type: 'line',
        source: SOURCE.site3d,
        minzoom: 14.5,
        paint: { 'line-color': palette.buildingOutline, 'line-width': zoomSteps(14.5, 0.4, 17, 1), 'line-opacity': 0.8 },
      },
    },
    {
      meta: { group: 'buildings3d' },
      spec: {
        id: 'site-3d',
        type: 'fill-extrusion',
        source: SOURCE.site3d,
        layout: { visibility: 'none' },
        paint: {
          'fill-extrusion-color': ['get', 'color'],
          'fill-extrusion-height': ['get', 'height'],
          'fill-extrusion-base': ['get', 'base'],
          'fill-extrusion-opacity': 1,
          'fill-extrusion-vertical-gradient': true,
        },
      },
    },
    {
      meta: {},
      spec: {
        id: 'site-fence',
        type: 'line',
        source: SOURCE.site,
        filter: kindIs('fence'),
        paint: { 'line-color': palette.fence, 'line-width': zoomSteps(13, 1, 17, 2.2), 'line-opacity': 0.9 },
      },
    },
    {
      // Тёмная окантовка стрелы: белая стрела читается предметом, а не разметкой (стоп-линия рядом тоже белая).
      meta: {},
      spec: {
        id: 'site-barrier-casing',
        type: 'line',
        source: SOURCE.site,
        filter: kindIs('barrier'),
        minzoom: 15.5,
        layout: { 'line-cap': 'round' },
        paint: { 'line-color': '#1B2A3F', 'line-opacity': 0.75, 'line-width': zoomSteps(15.5, 3.5, 18, 7.5) },
      },
    },
    {
      meta: {},
      spec: {
        id: 'site-barrier',
        type: 'line',
        source: SOURCE.site,
        filter: kindIs('barrier'),
        minzoom: 15.5,
        layout: { 'line-cap': 'round' },
        paint: {
          // Закрыт (и выезд, о котором сервер не сообщает) — обычное состояние: белая стрела поперёк полосы,
          // как настоящая, а не статусный цвет. Стрела движется — процесс, открыт — зелёный;
          // красный — только неисправность: нет связи с контроллером или помеха под стрелой (liveData.ts).
          'line-color': [
            'match',
            ['coalesce', ['feature-state', 'barrier'], 'none'],
            'fault',
            STATE_COLORS.action,
            'open',
            STATE_COLORS.ok,
            'opening',
            STATE_COLORS.process,
            'closing',
            STATE_COLORS.process,
            BOOM_COLOR,
          ],
          'line-width': zoomSteps(15.5, 2, 18, 5),
        },
      },
    },
    {
      meta: {},
      spec: {
        id: 'site-camera',
        type: 'symbol',
        source: SOURCE.site,
        filter: kindIs('camera'),
        minzoom: 16.5,
        layout: { 'icon-image': 'camera', 'icon-size': zoomSteps(16.5, 0.7, 18, 1), 'icon-allow-overlap': true },
      },
    },
  ];
}
