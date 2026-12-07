import { HOUR, type HourlyPointDTO, type KpiDTO } from '@tz/shared';
import { describe, expect, it } from 'vitest';
import { createFormatter } from '@/lib/format';
import { translate } from '@/lib/i18n';
import { trafficProvider } from './IntegrationPanel';
import { bySlotStatement, discrepancySummary, hourlyTakeaway, trucksStatement, waitStatement } from './kpiView';
import { supplierStatus, supplierVerdict, weightText } from './supplierView';
import { currentShift } from './useReportParams';

function kpi(patch: Partial<KpiDTO> = {}): KpiDTO {
  return {
    from: 0,
    to: 12 * HOUR,
    arrivals: 64,
    bySlotPct: 85.9,
    avgGateWaitMin: 9.4,
    baselineGateWaitMin: 95,
    avgTurnaroundMin: 40,
    completed: 41,
    baselineCompleted: 38.4,
    onSite: 5,
    waiting: 2,
    enRoute: 7,
    noShows: 0,
    discrepancies: 1,
    flaggedKg: 900,
    weighbridgeUtilPct: 62,
    ...patch,
  };
}

describe('waitStatement', () => {
  it('без первого взвешивания ожидание не показываем', () => {
    expect(waitStatement(kpi(), false)).toBeNull();
  });

  it('цель — вдвое меньше «до», округлена вверх до минуты', () => {
    expect(waitStatement(kpi(), true)).toEqual({
      valueMin: 9.4,
      baselineMin: 95,
      targetMin: 48,
      reached: true,
    });
    expect(waitStatement(kpi({ avgGateWaitMin: 50 }), true)?.reached).toBe(false);
  });
});

describe('trucksStatement', () => {
  it('сравнивает с базой и целью +20 %', () => {
    expect(trucksStatement(kpi(), true)).toEqual({
      completed: 41,
      baseline: 38,
      target: 47,
      reached: false,
      live: true,
    });
  });

  it('без базы (ночная смена) — только факт', () => {
    const view = trucksStatement(kpi({ baselineCompleted: 0 }), false);
    expect(view.baseline).toBeNull();
    expect(view.reached).toBeNull();
  });
});

describe('bySlotStatement', () => {
  it('целые проценты и «сколько из скольких»', () => {
    expect(bySlotStatement(kpi())).toEqual({ pct: 86, onTime: 55, arrivals: 64, target: 80, reached: true });
    expect(bySlotStatement(kpi({ arrivals: 0, bySlotPct: 0 }))).toBeNull();
  });
});

describe('hourlyTakeaway', () => {
  it('находит пики «до» и «сегодня» и пропускную способность', () => {
    const points: HourlyPointDTO[] = [
      { hour: 0, baseline: 6, planned: 5, actual: 4, capacity: 12.75 },
      { hour: HOUR, baseline: 17, planned: 11, actual: 11, capacity: 12.75 },
      { hour: 2 * HOUR, baseline: 15, planned: 10, actual: 0, capacity: 12.75 },
    ];
    expect(hourlyTakeaway(points)).toEqual({
      baselinePeak: { hour: HOUR, value: 17 },
      capacity: 12.75,
      actualPeak: { hour: HOUR, value: 11 },
    });
  });
});

describe('supplierStatus', () => {
  it('флаг сервера — систематический недовоз; близко к порогу — следим; иначе норма', () => {
    expect(supplierStatus({ flagged: true, cusum: 0 })).toBe('flagged');
    expect(supplierStatus({ flagged: false, cusum: 1.5 })).toBe('watch');
    expect(supplierStatus({ flagged: false, cusum: 0.4 })).toBe('clean');
  });
});

describe('supplierVerdict', () => {
  it('«в норме» уточняет, если по итогу привезли больше накладных', () => {
    expect(supplierVerdict({ flagged: false, cusum: 0.2, diffKg: -40 })).toBe('cleanMore');
    expect(supplierVerdict({ flagged: false, cusum: 0.2, diffKg: 0 })).toBe('clean');
    expect(supplierVerdict({ flagged: false, cusum: 0.2, diffKg: 300 })).toBe('clean');
    // Тревогу и «следим» перевес за период не отменяет.
    expect(supplierVerdict({ flagged: true, cusum: 0, diffKg: -500 })).toBe('flagged');
    expect(supplierVerdict({ flagged: false, cusum: 1.5, diffKg: -500 })).toBe('watch');
  });
});

describe('discrepancySummary', () => {
  it('рейсы вне допуска без недовезённых кг — это перевес, а не «спорный вес 0 т»', () => {
    expect(discrepancySummary(kpi({ discrepancies: 0, flaggedKg: 0 }))).toEqual({ kind: 'none' });
    expect(discrepancySummary(kpi({ discrepancies: 1, flaggedKg: 0 }))).toEqual({ kind: 'over', trips: 1 });
    expect(discrepancySummary(kpi({ discrepancies: 2, flaggedKg: 900 }))).toEqual({
      kind: 'short',
      trips: 2,
      shortKg: 900,
    });
  });
});

describe('weightText', () => {
  const f = createFormatter({ lang: 'ru', utcOffsetMin: 300, t: (key, params) => translate('ru', key, params) });
  const plain = (text: string) => text.replace(/[  ]/g, ' ');

  it('меньше тонны — в килограммах, иначе в тоннах', () => {
    expect(plain(weightText(f, 40))).toBe('40 кг');
    expect(plain(weightText(f, 999))).toBe('999 кг');
    expect(plain(weightText(f, 1250))).toBe('1,3 т');
    expect(plain(weightText(f, 24850))).toBe('24,9 т');
  });
});

describe('trafficProvider', () => {
  it('код адаптера пробок переводим в понятное название, неизвестный — «онлайн-сервис»', () => {
    expect(trafficProvider('sim')).toBe('sim');
    expect(trafficProvider('2gis')).toBe('2gis');
    expect(trafficProvider('none')).toBe('none');
    expect(trafficProvider('yandex')).toBe('other');
    expect(translate('ru', `report.integration.trafficProvider.${trafficProvider('sim')}`)).toBe('модель завода');
  });
});

describe('currentShift', () => {
  const shifts = [
    { id: 'day', name: 'Дневная', start: '08:00', end: '20:00' },
    { id: 'night', name: 'Ночная', start: '20:00', end: '08:00' },
  ];
  const offset = 300;
  // 25.11.2026 по заводу (UTC+5): 07:45 = 02:45 UTC.
  const at = (h: number, m: number) => Date.UTC(2026, 10, 25, h - 5, m);

  it('в 07:45 идёт ночная смена, начавшаяся вчера', () => {
    expect(currentShift(at(7, 45), shifts, offset)).toEqual({ date: '2026-11-24', shiftId: 'night' });
  });

  it('в 09:30 идёт дневная смена сегодня', () => {
    expect(currentShift(at(9, 30), shifts, offset)).toEqual({ date: '2026-11-25', shiftId: 'day' });
  });
});
