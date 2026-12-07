import { describe, expect, it } from 'vitest';
import {
  clamp,
  createRng,
  erf,
  hashSeed,
  iqr,
  lognormalCdf,
  lognormalQuantile,
  mad,
  median,
  normalCdf,
  normalQuantile,
  quantile,
  robustSigma,
  roundTo,
  stdDev,
  Z_P90,
} from '../../src/domain/stats';

describe('нормальное распределение', () => {
  it('erf совпадает с табличными значениями до 1e-6', () => {
    expect(erf(0)).toBeCloseTo(0, 6);
    expect(erf(0.5)).toBeCloseTo(0.5204999, 6);
    expect(erf(1)).toBeCloseTo(0.8427008, 6);
    expect(erf(-1)).toBeCloseTo(-0.8427008, 6);
    expect(erf(3)).toBeCloseTo(0.9999779, 6);
  });

  it('Φ и Φ⁻¹ взаимно обратны', () => {
    expect(normalCdf(0)).toBeCloseTo(0.5, 7);
    expect(normalCdf(1.96)).toBeCloseTo(0.975, 4);
    for (const p of [0.001, 0.01, 0.1, 0.3, 0.5, 0.8, 0.9, 0.99, 0.999]) {
      expect(normalCdf(normalQuantile(p))).toBeCloseTo(p, 6);
    }
    expect(normalQuantile(0.9)).toBeCloseTo(Z_P90, 6);
  });

  it('Φ⁻¹ отвергает p вне (0, 1)', () => {
    expect(() => normalQuantile(0)).toThrow(RangeError);
    expect(() => normalQuantile(1)).toThrow(RangeError);
  });

  it('логнормальная: медиана — 50-й процентиль, квантили упорядочены', () => {
    expect(lognormalCdf(600, 600, 0.2)).toBeCloseTo(0.5, 7);
    expect(lognormalCdf(0, 600, 0.2)).toBe(0);
    const p10 = lognormalQuantile(600, 0.2, 0.1);
    const p90 = lognormalQuantile(600, 0.2, 0.9);
    expect(p10).toBeLessThan(600);
    expect(p90).toBeGreaterThan(600);
    // Скошенность вправо: до P90 дальше, чем до P10.
    expect(p90 - 600).toBeGreaterThan(600 - p10);
  });
});

describe('описательная статистика', () => {
  it('медиана, квантили, IQR', () => {
    expect(median([5, 1, 3])).toBe(3);
    expect(median([4, 1, 3, 2])).toBe(2.5);
    expect(quantile([1, 2, 3, 4, 5], 0.9)).toBeCloseTo(4.6, 9);
    expect(iqr([1, 2, 3, 4, 5])).toBe(2);
  });

  it('MAD устойчива к выбросу', () => {
    expect(mad([1, 2, 3, 4, 1000])).toBe(1);
    expect(robustSigma([1, 2, 3, 4, 1000])).toBeCloseTo(1.4826, 4);
    expect(stdDev([2, 4, 4, 4, 5, 5, 7, 9])).toBe(2);
  });

  it('clamp и округление до шага', () => {
    expect(clamp(5, 0, 1)).toBe(1);
    expect(clamp(-5, 0, 1)).toBe(0);
    expect(roundTo(12_345, 20)).toBe(12_340);
    expect(roundTo(12_351, 20)).toBe(12_360);
  });
});

describe('детерминированный ГСЧ', () => {
  it('одно зерно — одна последовательность', () => {
    const a = createRng(42);
    const b = createRng(42);
    const seqA = Array.from({ length: 5 }, () => a.next());
    const seqB = Array.from({ length: 5 }, () => b.next());
    expect(seqA).toEqual(seqB);
    expect(createRng(43).next()).not.toBe(seqA[0]);
  });

  it('равномерность, целые и нормальные величины в разумных пределах', () => {
    const rng = createRng(7);
    const xs = Array.from({ length: 20_000 }, () => rng.normal(10, 2));
    const mean = xs.reduce((s, x) => s + x, 0) / xs.length;
    expect(mean).toBeCloseTo(10, 1);
    expect(stdDev(xs)).toBeCloseTo(2, 1);
    for (let i = 0; i < 1000; i++) {
      const k = rng.int(1, 3);
      expect(k).toBeGreaterThanOrEqual(1);
      expect(k).toBeLessThanOrEqual(3);
    }
  });

  it('shuffle сохраняет элементы и не меняет исходный массив, pick бросает на пустом', () => {
    const rng = createRng(1);
    const src = [1, 2, 3, 4, 5];
    const out = rng.shuffle(src);
    expect([...out].sort()).toEqual(src);
    expect(src).toEqual([1, 2, 3, 4, 5]);
    expect(() => rng.pick([])).toThrow(RangeError);
  });

  it('hashSeed стабилен', () => {
    expect(hashSeed('visit-1')).toBe(hashSeed('visit-1'));
    expect(hashSeed('visit-1')).not.toBe(hashSeed('visit-2'));
  });
});
