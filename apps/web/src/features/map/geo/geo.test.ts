import { describe, expect, it } from 'vitest';
import { ll } from '../testing/fixtureSite';
import { bearingDeg, distanceM, formatCoordinate, metersPerPixel, offsetLonLat, projectOnSegment } from './geodesy';
import { makePolyline, pointAt, projectOnPolyline, slicePolyline } from './polyline';

describe('геодезия', () => {
  it('считает расстояние и азимут на местности', () => {
    expect(distanceM(ll(0, 0), ll(100, 0))).toBeCloseTo(100, 0);
    expect(distanceM(ll(0, 0), ll(0, 250))).toBeCloseTo(250, 0);
    expect(bearingDeg(ll(0, 0), ll(0, 100))).toBeCloseTo(0, 0);
    expect(bearingDeg(ll(0, 0), ll(100, 0))).toBeCloseTo(90, 0);
    expect(bearingDeg(ll(0, 0), ll(-100, 0))).toBeCloseTo(270, 0);
  });

  it('сдвигает точку по азимуту', () => {
    const p = offsetLonLat(ll(0, 0), 90, 50);
    expect(distanceM(p, ll(50, 0))).toBeLessThan(0.5);
  });

  it('проецирует точку на отрезок и ограничивает концами', () => {
    const mid = projectOnSegment(ll(50, 10), ll(0, 0), ll(100, 0));
    expect(mid.t).toBeCloseTo(0.5, 2);
    expect(mid.distanceM).toBeCloseTo(10, 0);
    expect(projectOnSegment(ll(-30, 0), ll(0, 0), ll(100, 0)).t).toBe(0);
  });

  it('метры в пикселе уменьшаются вдвое на каждый уровень масштаба', () => {
    expect(metersPerPixel(49.49, 17) / metersPerPixel(49.49, 18)).toBeCloseTo(2, 6);
    expect(metersPerPixel(49.49, 18)).toBeGreaterThan(0.15);
    expect(metersPerPixel(49.49, 18)).toBeLessThan(0.25);
  });

  it('форматирует координаты с 5 знаками', () => {
    expect(formatCoordinate(49.489512, 'N', 'S', 'en')).toBe('49.48951° N');
    expect(formatCoordinate(-3.5, 'N', 'S', 'en')).toBe('3.50000° S');
  });
});

describe('полилиния', () => {
  const line = makePolyline([ll(0, 0), ll(100, 0), ll(100, 100)]);

  it('знает длину и точку с курсом на расстоянии', () => {
    expect(line.length).toBeCloseTo(200, 0);
    const p = pointAt(line, 150);
    expect(distanceM(p.at, ll(100, 50))).toBeLessThan(0.5);
    expect(p.heading).toBeCloseTo(0, 0);
    expect(pointAt(line, 50).heading).toBeCloseTo(90, 0);
    expect(distanceM(pointAt(line, 999).at, ll(100, 100))).toBeLessThan(0.5);
  });

  it('проецирует GPS на линию: пройденное расстояние и отступ', () => {
    const proj = projectOnPolyline(line, ll(110, 40));
    expect(proj.distance).toBeCloseTo(140, 0);
    expect(proj.offsetM).toBeCloseTo(10, 0);
    expect(proj.segment).toBe(1);
  });

  it('вырезает участок по ходу и в обратную сторону, не срезая углов', () => {
    const forward = slicePolyline(line, 50, 150);
    expect(forward).toHaveLength(3);
    expect(distanceM(forward[1]!, ll(100, 0))).toBeLessThan(0.5);
    expect(makePolyline(forward).length).toBeCloseTo(100, 0);
    const back = slicePolyline(line, 150, 50);
    expect(distanceM(back[0]!, ll(100, 50))).toBeLessThan(0.5);
    expect(distanceM(back[2]!, ll(50, 0))).toBeLessThan(0.5);
  });

  it('совпадающие точки выбрасывает, если не просили сохранить', () => {
    expect(makePolyline([ll(0, 0), ll(0, 0), ll(10, 0)]).points).toHaveLength(2);
    expect(makePolyline([ll(0, 0), ll(0, 0), ll(10, 0)], true).points).toHaveLength(3);
  });
});
