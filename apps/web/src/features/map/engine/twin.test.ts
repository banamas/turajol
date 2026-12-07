/**
 * «Цифровой двойник»: объёмы, тени, стоп-линии, материалы кровель, размер машин по масштабу
 * и перекраска подложки для снимка.
 */
import type { SiteFeature } from '@tz/shared';
import { describe, expect, it } from 'vitest';
import { bearingDeg, distanceM, metersPerPixel, offsetLonLat, type LonLat } from '../geo/geodesy';
import { imageryLayers, scaleWidth } from './basemap';
import { truckPxPerMeterStops } from './layers';
import { ROOF_COLORS } from './palette';
import { buildShadows, buildStopLines, buildVolumes, convexHull, footprintSize, roofMaterial, SUN_AZIMUTH_DEG } from './twin';
import { cabVariant, VEHICLE_KIND, VEHICLE_LENGTH_M } from './vehicles';

const ORIGIN: LonLat = [73.3, 49.49];

/** Прямоугольник along × across м, длинной стороной на восток. */
function rect(along: number, across: number, at: LonLat = ORIGIN): LonLat[][] {
  const a = at;
  const b = offsetLonLat(a, 90, along);
  const c = offsetLonLat(b, 0, across);
  const d = offsetLonLat(a, 0, across);
  return [[a, b, c, d, a]];
}

function circle(radius: number, at: LonLat = ORIGIN): LonLat[][] {
  const ring: LonLat[] = [];
  for (let i = 0; i <= 32; i++) ring.push(offsetLonLat(at, (360 * i) / 32, radius));
  return [ring];
}

function feature(id: string, kind: SiteFeature['properties']['kind'], coordinates: LonLat[][], props: Partial<SiteFeature['properties']> = {}): SiteFeature {
  return {
    type: 'Feature',
    id,
    geometry: { type: 'Polygon', coordinates },
    properties: { kind, name: null, heightM: null, widthM: null, pointId: null, materialId: null, lane: null, ...props },
  };
}

describe('материал кровли', () => {
  it('выбирается по виду, высоте и форме', () => {
    expect(roofMaterial(feature('tower', 'building', rect(24, 26), { heightM: 95 }))).toBe('concrete');
    expect(roofMaterial(feature('kiln', 'building', rect(156, 10), { heightM: 8 }))).toBe('rust');
    expect(roofMaterial(feature('bags', 'building', rect(120, 64), { heightM: 12, materialId: 'cement_bag' }))).toBe('metal_blue');
    expect(roofMaterial(feature('hopper', 'building', rect(36, 23), { heightM: 14, materialId: 'limestone' }))).toBe('rust');
    expect(roofMaterial(feature('booth', 'gatehouse', rect(14, 12), { heightM: 4 }))).toBe('white');
    expect(roofMaterial(feature('silo', 'silo', circle(12), { heightM: 42 }))).toBe('white');
  });

  it('одинаковый id — всегда одна и та же кровля', () => {
    const a = feature('mill', 'building', rect(50, 50), { heightM: 30 });
    expect(roofMaterial(a)).toBe(roofMaterial(a));
  });
});

describe('объёмы', () => {
  const colors = () => undefined;

  it('здание — один объём на всю высоту', () => {
    const volumes = buildVolumes({ features: [feature('b', 'building', rect(40, 20), { heightM: 22 })] }, colors);
    expect(volumes.features).toHaveLength(1);
    expect(volumes.features[0]!.properties).toMatchObject({ fid: 'b', base: 0, height: 22 });
  });

  it('широкий силос — купол из уступов, высота растёт к центру', () => {
    const parts = buildVolumes({ features: [feature('dome', 'silo', circle(30), { heightM: 40 })] }, colors).features;
    expect(parts.length).toBeGreaterThan(4);
    const heights = parts.map((p) => p.properties.height);
    expect(Math.max(...heights)).toBeCloseTo(40, 5);
    expect(heights).toEqual([...heights].sort((a, b) => a - b));
    expect(parts.every((p) => p.properties.color === ROOF_COLORS.dome)).toBe(true);
  });

  it('труба — бетон и красно-белые пояса наверху до полной высоты', () => {
    const parts = buildVolumes({ features: [feature('stack', 'stack', circle(3.5), { heightM: 110 })] }, colors).features;
    expect(parts[0]!.properties).toMatchObject({ base: 0, color: ROOF_COLORS.stack });
    expect(parts.some((p) => p.properties.color === ROOF_COLORS.stack_red)).toBe(true);
    expect(parts[parts.length - 1]!.properties.height).toBeCloseTo(110, 5);
  });

  it('склад навалом — три уступа цвета материала', () => {
    const parts = buildVolumes({ features: [feature('coal', 'stockpile', rect(130, 41), { materialId: 'coal' })] }, colors).features;
    expect(parts).toHaveLength(3);
    expect(new Set(parts.map((p) => p.properties.color))).toEqual(new Set(['#302F2C']));
  });

  it('конвейер — галерея на высоте и опоры от земли', () => {
    const line: SiteFeature = {
      type: 'Feature',
      id: 'conv',
      geometry: { type: 'LineString', coordinates: [ORIGIN, offsetLonLat(ORIGIN, 90, 60)] },
      properties: { kind: 'conveyor', name: null, heightM: null, widthM: null, pointId: null, materialId: null, lane: null },
    };
    const parts = buildVolumes({ features: [line] }, colors).features;
    const gallery = parts.filter((p) => p.properties.kind === 'conveyor');
    const pillars = parts.filter((p) => p.properties.kind === 'pillar');
    expect(gallery).toHaveLength(1);
    expect(gallery[0]!.properties.base).toBeGreaterThan(5);
    expect(pillars.length).toBeGreaterThanOrEqual(3);
    expect(pillars.every((p) => p.properties.base === 0 && p.properties.height === gallery[0]!.properties.base)).toBe(true);
  });
});

describe('тени', () => {
  it('одна тень на объект, вытянута от солнца на высоту × коэффициент', () => {
    const volumes = buildVolumes({ features: [feature('stack', 'stack', circle(3.5), { heightM: 100 })] }, () => undefined);
    const shadows = buildShadows(volumes);
    expect(shadows).toHaveLength(1);
    const ring = shadows[0]!.geometry.coordinates[0] as LonLat[];
    const far = ring.reduce((best, p) => (distanceM(ORIGIN, p) > distanceM(ORIGIN, best) ? p : best), ring[0]!);
    expect(distanceM(ORIGIN, far)).toBeGreaterThan(50);
    const direction = bearingDeg(ORIGIN, far);
    expect(Math.abs(direction - ((SUN_AZIMUTH_DEG + 180) % 360))).toBeLessThan(10);
  });

  it('выпуклая оболочка квадрата с точкой внутри — четыре вершины', () => {
    expect(convexHull([[0, 0], [1, 0], [1, 1], [0, 1], [0.5, 0.5]])).toHaveLength(4);
  });
});

describe('стоп-линии', () => {
  /** Полоса на восток 30 м и шлагбаум поперёк неё в 20 м от начала. */
  function gate(lane: 'booked' | 'exit'): SiteFeature[] {
    const end = offsetLonLat(ORIGIN, 90, 30);
    const at = offsetLonLat(ORIGIN, 90, 20);
    const base = { name: null, heightM: null, widthM: 3.5, pointId: 'gate1', materialId: null, lane };
    return [
      { type: 'Feature', id: `lane_${lane}`, geometry: { type: 'LineString', coordinates: [ORIGIN, end] }, properties: { ...base, kind: 'lane' } },
      {
        type: 'Feature',
        id: `barrier_${lane}`,
        geometry: { type: 'LineString', coordinates: [offsetLonLat(at, 0, 1.75), offsetLonLat(at, 180, 1.75)] },
        properties: { ...base, kind: 'barrier' },
      },
    ];
  }

  it('въезд — перед шлагбаумом по ходу полосы', () => {
    const [line] = buildStopLines({ features: gate('booked') });
    const p = line!.geometry.coordinates[0] as LonLat;
    expect(distanceM(ORIGIN, p)).toBeCloseTo(Math.hypot(17.5, 1.75), 0);
  });

  it('выезд — машины едут навстречу полосе, стоп-линия с другой стороны', () => {
    const [line] = buildStopLines({ features: gate('exit') });
    const p = line!.geometry.coordinates[0] as LonLat;
    expect(distanceM(ORIGIN, p)).toBeCloseTo(Math.hypot(22.5, 1.75), 0);
  });
});

describe('габарит', () => {
  it('длина и ширина прямоугольника', () => {
    const size = footprintSize(rect(156, 10)[0]!.slice(0, -1));
    expect(size.long).toBeCloseTo(156, 0);
    expect(size.short).toBeCloseTo(10, 0);
  });
});

describe('машины в настоящую величину', () => {
  const lat = 49.49;

  it('на крупном масштабе — ровно метры в пикселе, на мелком — не меньше читаемого', () => {
    const stops = truckPxPerMeterStops(lat);
    const [zoomLast, pxLast] = stops[stops.length - 1]!;
    expect(zoomLast).toBe(22);
    expect(pxLast).toBeCloseTo(1 / metersPerPixel(lat, 22), 6);
    // Узлы по возрастанию масштаба, размер не уменьшается.
    for (let i = 1; i < stops.length; i++) {
      expect(stops[i]![0]).toBeGreaterThan(stops[i - 1]![0]);
      expect(stops[i]![1]).toBeGreaterThanOrEqual(stops[i - 1]![1] - 1e-9);
    }
    // Последний «минимум» совпадает с настоящей величиной в своём узле (без скачка).
    const [zoomCatch, pxCatch] = stops[stops.length - 2]!;
    expect(pxCatch).toBeCloseTo(1 / metersPerPixel(lat, zoomCatch), 6);
  });

  it('вид машины и длина по типу, цвет кабины по номеру', () => {
    expect(VEHICLE_LENGTH_M[VEHICLE_KIND.tipper_trailer]).toBeGreaterThanOrEqual(16);
    expect(VEHICLE_LENGTH_M[VEHICLE_KIND.dump_truck]).toBeLessThan(11);
    expect(cabVariant('245KZA02')).toBe(cabVariant('245KZA02'));
  });
});

describe('подложка для снимка', () => {
  it('ширина дорог умножается в узлах interpolate, а не обёрткой над zoom', () => {
    expect(scaleWidth(['interpolate', ['linear'], ['zoom'], 5, 2, 10, 4], 0.5)).toEqual(['interpolate', ['linear'], ['zoom'], 5, 1, 10, 2]);
    expect(scaleWidth(3, 0.5)).toBe(1.5);
  });

  it('снимок внизу, поверх — только дороги и подписи, белые с тёмным ореолом', () => {
    const layers = imageryLayers('pm', 'satellite', 'ru');
    expect(layers[1]).toMatchObject({ id: 'satellite', type: 'raster' });
    expect(layers.some((l) => l.type === 'fill')).toBe(false);
    const locality = layers.find((l) => l.id === 'places_locality');
    expect(locality && locality.type === 'symbol' && locality.paint?.['text-color']).toBe('#FFFFFF');
  });
});
