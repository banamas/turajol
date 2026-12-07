import type { Lang } from '@tz/shared';
import { describe, expect, it } from 'vitest';
import { translate, type TFunction } from '@/lib/i18n';
import { longDate } from './longDate';

const tFor =
  (lang: Lang): TFunction =>
  (key, params) =>
    translate(lang, key, params);

/** Среда, 25 ноября 2026, 23:30 UTC — на заводе (UTC+5) уже четверг, 26 ноября. */
const LATE_EVENING_UTC = Date.UTC(2026, 10, 25, 23, 30);
const PLANT_OFFSET_MIN = 5 * 60;

describe('longDate', () => {
  it('день недели и месяц словами на языке водителя', () => {
    const noonUtc = Date.UTC(2026, 10, 25, 7, 0);
    expect(longDate(noonUtc, tFor('ru'), PLANT_OFFSET_MIN)).toBe('среда, 25 ноября');
    expect(longDate(noonUtc, tFor('kk'), PLANT_OFFSET_MIN)).toBe('25 қараша, сәрсенбі');
    expect(longDate(noonUtc, tFor('en'), PLANT_OFFSET_MIN)).toBe('Wednesday, November 25');
  });

  it('дата — по часам завода, а не по UTC', () => {
    expect(longDate(LATE_EVENING_UTC, tFor('ru'), PLANT_OFFSET_MIN)).toBe('четверг, 26 ноября');
  });
});
