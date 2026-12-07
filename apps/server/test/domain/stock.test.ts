import { HOUR } from '@tz/shared';
import { describe, expect, it } from 'vitest';
import { forecastStock, stockStatus, stockUrgency, type StockMaterial } from '../../src/domain/stock';
import { at } from './fixtures';

const LIMESTONE: StockMaterial = {
  direction: 'inbound',
  stockT: 2400,
  capacityT: 6000,
  minStockT: 800,
  ratePerDayT: 1200,
};
const CEMENT: StockMaterial = {
  direction: 'outbound',
  stockT: 6000,
  capacityT: 9000,
  minStockT: 0,
  ratePerDayT: 2000,
};
const NOW = at('08:00');

describe('срочность', () => {
  it('U = clamp((48 − τ)/40, 0, 1)', () => {
    expect(stockUrgency(null)).toBe(0);
    expect(stockUrgency(60)).toBe(0);
    expect(stockUrgency(48)).toBe(0);
    expect(stockUrgency(28)).toBeCloseTo(0.5, 9);
    expect(stockUrgency(8)).toBe(1);
    expect(stockUrgency(2)).toBe(1);
  });

  it('статус по срочности и текущему остатку', () => {
    expect(stockStatus(0, false)).toBe('ok');
    expect(stockStatus(0.1, false)).toBe('watch');
    expect(stockStatus(0.4, false)).toBe('risk');
    expect(stockStatus(0.7, false)).toBe('critical');
    expect(stockStatus(0, true)).toBe('critical');
  });
});

describe('прогноз сырья', () => {
  it('без машин: расход 50 т/ч, до минимума 32 ч — за горизонтом, но срочность уже 0.4', () => {
    const f = forecastStock({ materialId: 'limestone', material: LIMESTONE, trucks: [], now: NOW });
    expect(f.points).toHaveLength(97);
    expect(f.points[0]).toEqual({ at: NOW, stockT: 2400 });
    expect(f.points[96]!.stockT).toBeCloseTo(1200, 6);
    expect(f.hoursToMin).toBeNull();
    expect(f.urgency).toBeCloseTo(0.4, 2);
    expect(f.status).toBe('risk');
    expect(f.coverDays).toBe(2);
    expect(f.hoursToFull).toBeNull();
  });

  it('кризис: запаса на 4 часа — критично', () => {
    const f = forecastStock({
      materialId: 'limestone',
      material: { ...LIMESTONE, stockT: 1000 },
      trucks: [],
      now: NOW,
    });
    expect(f.hoursToMin!).toBeCloseTo(4.25, 0);
    expect(f.urgency).toBe(1);
    expect(f.status).toBe('critical');
  });

  it('машины в пути и записанные пополняют запас; пессимистичная граница ниже ожидаемой', () => {
    const trucks = [
      { kind: 'on_site' as const, qT: 25 },
      { kind: 'en_route' as const, qT: 25, etaAt: NOW + HOUR, sigma: 0.2 },
      { kind: 'booked' as const, qT: 25, slotStart: NOW + 3 * HOUR, slotEnd: NOW + 3.5 * HOUR, pShow: 0.9 },
    ];
    const f = forecastStock({
      materialId: 'limestone',
      material: { ...LIMESTONE, stockT: 1000 },
      trucks,
      now: NOW,
    });
    const bare = forecastStock({
      materialId: 'limestone',
      material: { ...LIMESTONE, stockT: 1000 },
      trucks: [],
      now: NOW,
    });
    expect(f.expectedDeliveriesT).toBeCloseTo(25 + 25 + 22.5, 0);
    expect(f.points[0]!.stockT).toBe(1025);
    // Через 2 часа машина в пути почти наверняка приехала.
    expect(f.points[8]!.stockT).toBeGreaterThan(bare.points[8]!.stockT + 49);
    // Через 30 минут она ещё в пути: граница P10 ниже ожидаемого запаса.
    const idx = 2;
    expect(f.boundPoints[idx]!.stockT).toBeLessThanOrEqual(f.points[idx]!.stockT);
    expect(f.hoursToMin!).toBeGreaterThan(bare.hoursToMin!);
  });
});

describe('прогноз продукции', () => {
  it('силос заполняется выпуском, вывоз его разгружает', () => {
    const f = forecastStock({ materialId: 'cement_bulk', material: CEMENT, trucks: [], now: NOW });
    expect(f.hoursToFull).toBeNull();
    expect(f.hoursToMin).toBeNull();
    expect(f.urgency).toBeCloseTo((48 - 36) / 40, 2);
    expect(f.status).toBe('watch');
    expect(f.coverDays).toBe(1.5);
  });

  it('силос заполнен больше чем на 90 % — вывоз срочен', () => {
    const f = forecastStock({
      materialId: 'cement_bulk',
      material: { ...CEMENT, stockT: 8300 },
      trucks: [],
      now: NOW,
    });
    expect(f.urgency).toBeGreaterThanOrEqual(0.7);
    expect(f.status).toBe('critical');
    expect(f.hoursToFull).toBeCloseTo(8.5, 0);
  });

  it('машины вывоза отодвигают переполнение', () => {
    const trucks = Array.from({ length: 10 }, () => ({ kind: 'on_site' as const, qT: 30 }));
    const base = forecastStock({
      materialId: 'cement_bulk',
      material: { ...CEMENT, stockT: 8300 },
      trucks: [],
      now: NOW,
    });
    const relieved = forecastStock({
      materialId: 'cement_bulk',
      material: { ...CEMENT, stockT: 8300 },
      trucks,
      now: NOW,
    });
    expect(relieved.points[0]!.stockT).toBe(8000);
    expect(relieved.hoursToFull!).toBeGreaterThan(base.hoursToFull!);
  });
});
