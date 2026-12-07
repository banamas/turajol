/**
 * ГИС-модуль TuraJol: карта завода и подъездов на MapLibre GL с локальной подложкой OpenStreetMap.
 *
 *   <GisMap site routes suppliers materials trucks base overlays events onReady>
 *     …элементы управления (MapSearch, LayersControl, MapLegend) и MapPopup…
 *   </GisMap>
 *
 * Машины ставятся в физические места по статусу рейса (site/stations.ts) и ездят по дорогам
 * (site/router.ts, site/paths.ts, trucks/animator.ts). Цвета — по docs/DATA_PRINCIPLES.md §4 (trucks/style.ts).
 */
// Карта (MapLibre ≈ 800 КБ) грузится отдельным куском сборки — экран открывается, не дожидаясь её.
export { GisMap } from './LazyGisMap';
export type { GisMapProps } from './GisMap';
export type { MapController, MapEvents, MapInsets, MapObjectRef, TruckInput } from './engine/MapController';
export type { BaseLayer, OverlayToggles } from './engine/style';
export type { OverlayGroup } from './engine/layers';
export type { LonLat } from './geo/geodesy';
export { DEFAULT_OVERLAYS, effectiveBase, useMapPreferences, useSatelliteBlock, type SatelliteBlock } from './useMapPreferences';
export { MapSearch, type SearchItem } from './ui/MapSearch';
export { LayersControl, type LayersVariant } from './ui/LayersControl';
export { MapLegend, TruckGlyph } from './ui/MapLegend';
export { MapPopup } from './ui/MapPopup';
export {
  arrivalOutlook,
  alertSeverityByVisit,
  lateRisk,
  truckTone,
  TRUCK_TONE_COLOR,
  type ArrivalOutlook,
  type LateRisk,
  type OutlookSettings,
  type TruckTone,
} from './trucks/style';
export type { Station, StationKind } from './site/stations';
