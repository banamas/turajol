/**
 * Генплан (SiteDTO) → GeoJSON для MapLibre: плоские свойства (название на языке интерфейса,
 * цвет материала, ранг подписи) и точки подписей там, где линия коротка (полосы КПП).
 */
import type { Lang, MaterialDTO, SiteDTO, SiteFeature, SiteFeatureKind } from '@tz/shared';
import type { Feature, FeatureCollection, Geometry, Point } from 'geojson';
import { bearingDeg } from '../geo/geodesy';
import { makePolyline, pointAt } from '../geo/polyline';

export interface SiteFeatureProperties {
  readonly fid: string;
  readonly kind: SiteFeatureKind;
  readonly name: string;
  readonly heightM: number;
  readonly widthM: number;
  readonly pointId: string;
  readonly materialId: string;
  readonly lane: string;
  /** Цвет материала (места разгрузки, склады) или пусто. */
  readonly color: string;
  /** Крупные объекты подписываем раньше (на меньшем масштабе). */
  readonly major: boolean;
  /** Поворот подписи вдоль линии, градусы (для полос КПП). */
  readonly rotate: number;
}

const DEFAULT_MATERIAL_COLOR = '#8794A6';
/** Объекты выше этого (м) — «крупные»: подпись видна уже при обзоре всего завода. */
const MAJOR_HEIGHT_M = 25;

function nameOf(feature: SiteFeature, lang: Lang): string {
  const name = feature.properties.name;
  return name ? name[lang] || name.ru : '';
}

function isMajor(feature: SiteFeature): boolean {
  const p = feature.properties;
  // Склады навалом невысокие, но с высоты заметны по площади — подписываем их на обзоре, как цеха.
  if (p.kind === 'zone' || p.kind === 'parking' || p.kind === 'gatehouse' || p.kind === 'weighbridge' || p.kind === 'stockpile') return true;
  return (p.heightM ?? 0) >= MAJOR_HEIGHT_M;
}

export function siteFeatureId(feature: SiteFeature): string {
  return feature.id;
}

export function buildSiteCollection(
  site: Pick<SiteDTO, 'features'>,
  lang: Lang,
  materials: readonly Pick<MaterialDTO, 'id' | 'color'>[],
): FeatureCollection<Geometry, SiteFeatureProperties> {
  const colors = new Map(materials.map((m) => [m.id, m.color]));
  const features: Feature<Geometry, SiteFeatureProperties>[] = site.features.map((f) => ({
    type: 'Feature',
    id: f.id,
    geometry: f.geometry as Geometry,
    properties: {
      fid: f.id,
      kind: f.properties.kind,
      name: nameOf(f, lang),
      heightM: f.properties.heightM ?? 0,
      widthM: f.properties.widthM ?? 0,
      pointId: f.properties.pointId ?? '',
      materialId: f.properties.materialId ?? '',
      lane: f.properties.lane ?? '',
      color: f.properties.materialId ? (colors.get(f.properties.materialId) ?? DEFAULT_MATERIAL_COLOR) : DEFAULT_MATERIAL_COLOR,
      major: isMajor(f),
      rotate: 0,
    },
  }));
  return { type: 'FeatureCollection', features };
}

/**
 * Поворот подписи вдоль линии с азимутом bearing так, чтобы текст читался слева направо:
 * горизонтальный текст смотрит на восток (90°), поворот — по часовой, итог в пределах ±90°.
 */
export function readableRotation(bearing: number): number {
  let r = bearing - 90;
  while (r > 90) r -= 180;
  while (r <= -90) r += 180;
  return r;
}

/** Доля длины полосы, где стоит подпись: перед шлагбаумом, на прямом участке. */
const LANE_LABEL_AT = 0.55;

/** Точки подписей полос КПП («По записи / Без записи / Выезд») с поворотом вдоль полосы. */
export function buildLaneLabels(site: Pick<SiteDTO, 'features'>, lang: Lang): FeatureCollection<Point, SiteFeatureProperties> {
  const features: Feature<Point, SiteFeatureProperties>[] = [];
  for (const f of site.features) {
    if (f.properties.kind !== 'lane' || f.geometry.type !== 'LineString') continue;
    const line = makePolyline(f.geometry.coordinates);
    if (line.points.length < 2) continue;
    const p = pointAt(line, line.length * LANE_LABEL_AT);
    const last = line.points[line.points.length - 1]!;
    const prev = line.points[line.points.length - 2]!;
    features.push({
      type: 'Feature',
      id: `${f.id}_label`,
      geometry: { type: 'Point', coordinates: [p.at[0], p.at[1]] },
      properties: {
        fid: f.id,
        kind: 'lane',
        name: nameOf(f, lang),
        heightM: 0,
        widthM: 0,
        pointId: f.properties.pointId ?? '',
        materialId: '',
        lane: f.properties.lane ?? '',
        color: DEFAULT_MATERIAL_COLOR,
        major: false,
        rotate: readableRotation(bearingDeg(prev, last)),
      },
    });
  }
  return { type: 'FeatureCollection', features };
}
