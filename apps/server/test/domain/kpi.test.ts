import { describe, expect, it } from 'vitest';
import {
  arrivedBySlot,
  baselineFromSettings,
  computeHourly,
  computeKpi,
  gateWaitStats,
  type KpiVisitRow,
} from '../../src/domain/kpi';
import { at, SETTINGS, UTC_OFFSET_MIN } from './fixtures';

function row(overrides: Partial<KpiVisitRow>): KpiVisitRow {
  return {
    status: 'booked',
    channel: 'app',
    slotStart: null,
    slotEnd: null,
    arrivedAt: null,
    gateInAt: null,
    weigh1At: null,
    weigh2At: null,
    gateOutAt: null,
    verdict: null,
    diffKg: null,
    ...overrides,
  };
}

/** Маленький день: два по записи, один опоздавший, один без записи, неявка, отмена и машины в работе. */
const ROWS: KpiVisitRow[] = [
  // По записи, приехал заранее на стоянку, заехал в окно.
  row({
    status: 'completed',
    slotStart: at('09:00'),
    slotEnd: at('09:30'),
    arrivedAt: at('08:50'),
    gateInAt: at('09:05'),
    weigh1At: at('09:10'),
    weigh2At: at('09:40'),
    gateOutAt: at('09:45'),
    verdict: 'ok',
    diffKg: 30,
  }),
  // Опоздал (заезд 10:00 > 09:30 + 15), расхождение warning.
  row({
    status: 'completed',
    slotStart: at('09:00'),
    slotEnd: at('09:30'),
    gateInAt: at('10:00'),
    weigh1At: at('10:20'),
    weigh2At: at('10:50'),
    gateOutAt: at('11:00'),
    verdict: 'warning',
    diffKg: 400,
  }),
  // Без записи — портит долю «по записи».
  row({ status: 'processing', channel: 'walk_in', gateInAt: at('09:30'), weigh1At: at('09:50') }),
  // Перевес (critical), но недовеса нет — в «спорные кг» не идёт.
  row({
    status: 'completed',
    slotStart: at('10:30'),
    slotEnd: at('11:00'),
    gateInAt: at('10:35'),
    weigh1At: at('10:45'),
    weigh2At: at('11:10'),
    gateOutAt: at('11:15'),
    verdict: 'critical',
    diffKg: -300,
  }),
  row({ status: 'no_show', slotStart: at('10:00'), slotEnd: at('10:30') }),
  row({ status: 'cancelled', slotStart: at('10:30'), slotEnd: at('11:00') }),
  row({ status: 'en_route', slotStart: at('12:00'), slotEnd: at('12:30') }),
  row({ status: 'arrived', slotStart: at('11:00'), slotEnd: at('11:30'), arrivedAt: at('10:30') }),
];

const BASELINE = baselineFromSettings(SETTINGS);

describe('показатели смены', () => {
  it('база аудита из настроек', () => {
    expect(BASELINE).toMatchObject({
      gateWaitMin: 95,
      trucksPerShift: 96,
      shiftHours: 12,
      hourlyStartHour: 7,
    });
  });

  it('определения KPI на маленьком дне', () => {
    const kpi = computeKpi({
      from: at('07:00'),
      to: at('21:00'),
      now: at('12:00'),
      utcOffsetMin: UTC_OFFSET_MIN,
      rows: ROWS,
      baseline: BASELINE,
      weighbridgeCount: 2,
      weighMinutes: 4,
    });
    expect(kpi).toEqual({
      from: at('07:00'),
      to: at('21:00'),
      arrivals: 4,
      bySlotPct: 50,
      avgGateWaitMin: 17.5,
      baselineGateWaitMin: 95,
      avgTurnaroundMin: 46.7,
      completed: 3,
      // Дневная смена 08–20, прошло 4 часа из 12 → 96·4/12.
      baselineCompleted: 32,
      onSite: 1,
      waiting: 1,
      enRoute: 1,
      noShows: 1,
      discrepancies: 2,
      flaggedKg: 400,
      // 7 взвешиваний × 4 мин / (2 весовые × 300 мин).
      weighbridgeUtilPct: 4.7,
    });
  });

  it('«по записи» — окно ± 15 минут', () => {
    const base = { slotStart: at('09:00'), slotEnd: at('09:30') };
    expect(arrivedBySlot(row({ ...base, gateInAt: at('08:45') }))).toBe(true);
    expect(arrivedBySlot(row({ ...base, gateInAt: at('08:44') }))).toBe(false);
    expect(arrivedBySlot(row({ ...base, gateInAt: at('09:45') }))).toBe(true);
    expect(arrivedBySlot(row({ gateInAt: at('09:10') }))).toBe(false);
  });

  it('ожидание у ворот: медиана, P90 и «скорректированное» без раннего приезда', () => {
    const early = row({
      slotStart: at('10:00'),
      slotEnd: at('10:30'),
      arrivedAt: at('09:00'),
      weigh1At: at('10:05'),
    });
    const stats = gateWaitStats([...ROWS, early], at('07:00'), at('21:00'));
    expect(stats.n).toBe(5);
    expect(stats.medianMin).toBe(20);
    expect(stats.p90Min).toBeGreaterThan(20);
    expect(stats.adjustedMeanMin).toBeLessThan(stats.meanMin);
    expect(gateWaitStats([], at('07:00'), at('21:00')).n).toBe(0);
  });
});

describe('почасовой график', () => {
  it('база, план, факт и пропускная способность по часам', () => {
    const points = computeHourly({
      from: at('07:00'),
      to: at('21:00'),
      utcOffsetMin: UTC_OFFSET_MIN,
      rows: ROWS,
      baseline: BASELINE,
      slotCapacity: 6,
      slotMinutes: 30,
    });
    expect(points).toHaveLength(14);
    expect(points[0]).toEqual({ hour: at('07:00'), baseline: 6, planned: 0, actual: 0, capacity: 12 });
    expect(points[2]).toEqual({ hour: at('09:00'), baseline: 17, planned: 2, actual: 2, capacity: 12 });
    expect(points[3]).toEqual({ hour: at('10:00'), baseline: 15, planned: 2, actual: 2, capacity: 12 });
    expect(points[13]!.baseline).toBe(2);
  });
});
