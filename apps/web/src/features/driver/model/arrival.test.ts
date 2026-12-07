import { MINUTE } from '@tz/shared';
import { describe, expect, it } from 'vitest';
import { T0 } from './fixtures';
import { arrivalRange, arrivalVerdict } from './arrival';

describe('arrivalRange', () => {
  it('диапазон округляется наружу до 5 минут: 09:02–09:23 → 09:00–09:25', () => {
    expect(arrivalRange(T0 + 2 * MINUTE, T0 + 23 * MINUTE)).toEqual({
      kind: 'range',
      from: T0,
      to: T0 + 25 * MINUTE,
    });
  });

  it('схлопнувшийся прогноз — одно время «≈ 09:30», а не «09:30–09:30»', () => {
    expect(arrivalRange(T0 + 30 * MINUTE, T0 + 30 * MINUTE)).toEqual({ kind: 'point', at: T0 + 30 * MINUTE });
  });

  it('перепутанные границы не ломают диапазон', () => {
    expect(arrivalRange(T0 + 20 * MINUTE, T0 + 10 * MINUTE)).toEqual({
      kind: 'range',
      from: T0 + 10 * MINUTE,
      to: T0 + 20 * MINUTE,
    });
  });
});

describe('arrivalVerdict', () => {
  it('успевает / может не успеть — по порогу из настроек; без оценки — молчим', () => {
    expect(arrivalVerdict({ pLate: 0.2 }, 0.6)).toBe('on_time');
    expect(arrivalVerdict({ pLate: 0.6 }, 0.6)).toBe('late_risk');
    expect(arrivalVerdict({ pLate: null }, 0.6)).toBeNull();
  });
});
