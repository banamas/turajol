import { MINUTE } from '@tz/shared';
import { describe, expect, it } from 'vitest';
import { makeNotification, makeVisit, T0 } from './fixtures';
import { fasterThanBaselineMs, timeAtPlantMs } from './tripStats';
import { estimateParkingWaitMin, idlingSavings, shouldNudgeIdling } from './waiting';
import { overloadFromNotifications, receiptVerdict, weightReceipt } from './weights';

const settings = { callAheadMin: 15, weighMinutes: 4, weighbridgeCount: 2 };

describe('estimateParkingWaitMin', () => {
  it('только для машины на стоянке', () => {
    expect(estimateParkingWaitMin(makeVisit(), settings, T0)).toBeNull();
  });

  it('приехал заранее — ждать до вызова за 15 мин до окна', () => {
    const visit = makeVisit({ status: 'arrived', slotStart: T0 + 60 * MINUTE });
    expect(estimateParkingWaitMin(visit, settings, T0)).toBe(45);
  });

  it('окно уже идёт — по очереди: каждая машина впереди ≈ 4 мин (2 взвешивания на 2 весах)', () => {
    const visit = makeVisit({ status: 'arrived', slotStart: T0 - 10 * MINUTE, queuePosition: 4 });
    expect(estimateParkingWaitMin(visit, settings, T0)).toBe(12);
  });
});

describe('shouldNudgeIdling', () => {
  it('подсказка «заглушите двигатель» — от 15 мин до 3 ч ожидания, не для ночёвки', () => {
    expect(shouldNudgeIdling(null)).toBe(false);
    expect(shouldNudgeIdling(10)).toBe(false);
    expect(shouldNudgeIdling(45)).toBe(true);
    expect(shouldNudgeIdling(12 * 60)).toBe(false);
  });
});

describe('idlingSavings', () => {
  it('3 л/ч холостого хода: 50 мин ≈ 2,5 л', () => {
    expect(idlingSavings(50)).toEqual({ litres: 2.5, kzt: 780 });
  });

  it('отрицательное ожидание — ноль', () => {
    expect(idlingSavings(-5)).toEqual({ litres: 0, kzt: 0 });
  });
});

describe('weightReceipt', () => {
  const weights = {
    firstKg: 38_000,
    secondKg: 14_000,
    netKg: 24_000,
    diffKg: 150,
    diffPct: 0.6,
    toleranceKg: 200,
    verdict: 'ok' as const,
  };

  it('привоз: въехал гружёным (брутто), выехал пустым (тара)', () => {
    const receipt = weightReceipt(makeVisit({ weights }));
    expect(receipt).toMatchObject({ grossKg: 38_000, tareKg: 14_000, netKg: 24_000, complete: true });
  });

  it('вывоз: наоборот', () => {
    const receipt = weightReceipt(
      makeVisit({ direction: 'outbound', weights: { ...weights, firstKg: 14_000, secondKg: 38_000 } }),
    );
    expect(receipt).toMatchObject({ grossKg: 38_000, tareKg: 14_000 });
  });

  it('до первого взвешивания чека нет', () => {
    expect(weightReceipt(makeVisit())).toBeNull();
  });
});

describe('receiptVerdict', () => {
  const complete = (diffKg: number | null, verdict: 'ok' | 'warning' | 'critical' | null) =>
    weightReceipt(
      makeVisit({
        weights: {
          firstKg: 36_540,
          secondKg: 14_060,
          netKg: 22_480,
          diffKg,
          diffPct: null,
          toleranceKg: 450,
          verdict,
        },
      }),
    );

  it('недовес в пределах допуска — «совпал», разница по модулю', () => {
    const receipt = complete(20, 'ok');
    expect(receipt && receiptVerdict(receipt)).toEqual({
      kind: 'match',
      diffKg: 20,
      shortage: true,
      toleranceKg: 450,
    });
  });

  it('перевес сверх допуска и сильное расхождение — свои слова', () => {
    const off = complete(-600, 'warning');
    expect(off && receiptVerdict(off)).toMatchObject({ kind: 'off', diffKg: 600, shortage: false });
    const check = complete(2_000, 'critical');
    expect(check && receiptVerdict(check)).toMatchObject({ kind: 'check', shortage: true });
  });

  it('без накладной или до второго взвешивания — вывода нет', () => {
    const noWaybill = complete(null, null);
    expect(noWaybill && receiptVerdict(noWaybill)).toBeNull();
    const half = weightReceipt(
      makeVisit({ weights: { ...makeVisit().weights, firstKg: 36_540, verdict: 'ok', diffKg: 0 } }),
    );
    expect(half && receiptVerdict(half)).toBeNull();
  });
});

describe('overloadFromNotifications', () => {
  const weighed = (at: number, overloadKg: number, visitId = 'vis_1') =>
    makeNotification({ id: `n${at}`, at, visitId, kind: 'weighed', params: { overloadKg } });

  it('берём последнее взвешивание этого рейса', () => {
    expect(overloadFromNotifications([weighed(1, 0), weighed(2, 1_200)], 'vis_1')).toBe(1_200);
    expect(overloadFromNotifications([weighed(2, 1_200), weighed(3, 0)], 'vis_1')).toBeNull();
  });

  it('чужой рейс и отсутствие перегруза — не предупреждаем', () => {
    expect(overloadFromNotifications([weighed(1, 900, 'vis_2')], 'vis_1')).toBeNull();
    expect(overloadFromNotifications([], 'vis_1')).toBeNull();
  });
});

describe('итог рейса', () => {
  it('время на заводе — от въезда через КПП до выезда', () => {
    const visit = makeVisit({
      times: { ...makeVisit().times, arrivedAt: T0 - 30 * MINUTE, gateInAt: T0, gateOutAt: T0 + 47 * MINUTE },
    });
    expect(timeAtPlantMs(visit)).toBe(47 * MINUTE);
  });

  it('быстрее базовой линии — разница, иначе null', () => {
    expect(fasterThanBaselineMs(47 * MINUTE, 95)).toBe(48 * MINUTE);
    expect(fasterThanBaselineMs(120 * MINUTE, 95)).toBeNull();
  });
});
