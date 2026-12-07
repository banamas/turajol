import { describe, expect, it } from 'vitest';
import {
  bearingDeg,
  distanceToEndM,
  haversineM,
  pointAlongPolyline,
  preparePolyline,
  projectOntoPolyline,
  segmentIndexAt,
} from '../../src/domain/geo';
import { northboundRoute, PLANT_GATE } from './fixtures';

describe('расстояния и азимуты', () => {
  it('1° широты ≈ 111.2 км', () => {
    expect(haversineM({ lat: 50, lon: 72 }, { lat: 51, lon: 72 })).toBeCloseTo(111_195, -2);
    expect(haversineM(PLANT_GATE, PLANT_GATE)).toBe(0);
  });

  it('азимут: север 0°, восток ≈ 90°', () => {
    expect(bearingDeg({ lat: 50, lon: 72 }, { lat: 51, lon: 72 })).toBeCloseTo(0, 6);
    expect(bearingDeg({ lat: 50, lon: 72 }, { lat: 50, lon: 73 })).toBeCloseTo(90, 0);
  });
});

describe('полилиния', () => {
  const line = preparePolyline(northboundRoute(30));

  it('накопленные расстояния растут, длина ≈ 30 км', () => {
    expect(line.totalM).toBeGreaterThan(30_000);
    expect(line.totalM).toBeLessThan(30_200);
    for (let i = 1; i < line.cumM.length; i++) expect(line.cumM[i]!).toBeGreaterThan(line.cumM[i - 1]!);
  });

  it('пустая полилиния — ошибка', () => {
    expect(() => preparePolyline([])).toThrow(RangeError);
  });

  it('pointAlongPolyline и проекция — обратные операции', () => {
    for (const d of [0, 1234, 15_000, 29_000, line.totalM]) {
      const pt = pointAlongPolyline(line, d);
      const proj = projectOntoPolyline(line, pt);
      expect(proj.alongM).toBeCloseTo(d, -1);
      expect(proj.lateralM).toBeLessThan(1);
      expect(proj.remainingM).toBeCloseTo(line.totalM - d, -1);
    }
  });

  it('точка за концами прижимается к концам, направление — на север', () => {
    expect(pointAlongPolyline(line, -100).lat).toBeCloseTo(line.points[0]!.lat, 9);
    expect(pointAlongPolyline(line, 1e9).lat).toBeCloseTo(PLANT_GATE.lat, 9);
    const bearing = pointAlongPolyline(line, 10_000).bearingDeg;
    expect(Math.min(bearing, 360 - bearing)).toBeLessThan(5);
  });

  it('боковое смещение считается в метрах', () => {
    const onRoute = pointAlongPolyline(line, 10_000);
    // 0.005° долготы на широте 50° ≈ 357 м.
    const aside = { lat: onRoute.lat, lon: onRoute.lon + 0.005 };
    const proj = projectOntoPolyline(line, aside);
    expect(proj.lateralM).toBeGreaterThan(300);
    expect(proj.lateralM).toBeLessThan(400);
  });

  it('монотонное окно поиска не даёт прыгнуть назад по маршруту', () => {
    // Маршрут-петля: туда и обратно по одной дороге; точка у начала совпадает с концом петли.
    const loop = preparePolyline([
      [50.0, 72.9],
      [50.05, 72.9],
      [50.1, 72.9],
      [50.05, 72.9001],
      [50.0, 72.9001],
    ]);
    // Пинг чуть ближе к «прямому» участку, но машина уже на обратном (прошлый сегмент — 3).
    const p = { lat: 50.01, lon: 72.90004 };
    const free = projectOntoPolyline(loop, p);
    const windowed = projectOntoPolyline(loop, p, 3, { back: 0, ahead: 40 });
    expect(free.segmentIdx).toBe(0);
    expect(windowed.segmentIdx).toBe(3);
    expect(windowed.remainingM).toBeLessThan(2000);
    expect(free.remainingM).toBeGreaterThan(20_000);
  });

  it('distanceToEndM и segmentIndexAt', () => {
    const start = line.points[0]!;
    expect(distanceToEndM(line, start)).toBeCloseTo(line.totalM, -1);
    expect(segmentIndexAt(line, 0)).toBe(0);
    expect(segmentIndexAt(line, line.totalM)).toBe(line.points.length - 2);
  });

  it('полилиния из одной точки', () => {
    const single = preparePolyline([[50, 72]]);
    expect(single.totalM).toBe(0);
    expect(pointAlongPolyline(single, 10)).toMatchObject({ lat: 50, lon: 72 });
    expect(projectOntoPolyline(single, { lat: 50.001, lon: 72 }).lateralM).toBeCloseTo(111, 0);
  });
});
