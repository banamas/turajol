import { MINUTE, type VisitDTO } from '@tz/shared';
import { describe, expect, it } from 'vitest';
import { CUSUM_ALARM_SIGMAS, cusumAlarmShare, cusumSigmas } from './cusum';
import { hasGateWaitSample } from './kpiView';
import { median, summarizeTurnaround } from './turnaround';
import { countByFilter, selectVisits } from './visitSelection';

const T0 = Date.UTC(2026, 10, 29, 3, 0); // 08:00 по заводу (UTC+5)

function visit(overrides: Partial<VisitDTO> & { id: string }): VisitDTO {
  const base: VisitDTO = {
    id: overrides.id,
    number: `ТЖ-${overrides.id}`,
    status: 'completed',
    direction: 'inbound',
    channel: 'app',
    simulated: true,
    plate: '347KTX02',
    vehicleType: 'dump_truck',
    driverId: 'd',
    driverName: 'Даурен',
    driverPhone: '+77000000001',
    driverLang: 'ru',
    driverReliable: false,
    materialId: 'clay',
    supplierId: 'sup_clay2',
    supplierName: 'Глиняный карьер №2 (демо)',
    waybillId: null,
    waybillNumber: null,
    declaredNetKg: null,
    slotStart: T0,
    slotEnd: T0 + 30 * MINUTE,
    originalSlotStart: T0,
    priority: 0,
    priorityReasons: [],
    eta: {
      at: null,
      p10At: null,
      p90At: null,
      pLate: null,
      distanceKm: null,
      speedKmh: null,
      lat: null,
      lon: null,
      source: 'none',
      trafficFactor: null,
      stopped: false,
      updatedAt: null,
    },
    delayReportedMin: null,
    earlyReport: false,
    breakdownAt: null,
    standby: false,
    autoMoves: 0,
    reweighRequestedAt: null,
    queuePosition: null,
    weighbridgeId: 'wb1',
    pointId: null,
    times: {
      bookedAt: T0 - 60 * MINUTE,
      confirmedAt: null,
      departedAt: null,
      arrivedAt: T0,
      calledAt: null,
      gateInAt: T0 + 10 * MINUTE,
      weigh1At: T0 + 14 * MINUTE,
      processingAt: T0 + 20 * MINUTE,
      weigh2At: T0 + 40 * MINUTE,
      gateOutAt: T0 + 44 * MINUTE,
      cancelledAt: null,
    },
    weights: {
      firstKg: null,
      secondKg: null,
      netKg: null,
      diffKg: null,
      diffPct: null,
      toleranceKg: null,
      verdict: null,
    },
    holdReason: null,
    passCode: `TZ-${overrides.id}`,
  };
  return { ...base, ...overrides };
}

describe('turnaround', () => {
  it('медиана чётного и нечётного ряда', () => {
    expect(median([3, 1, 2])).toBe(2);
    expect(median([4, 1, 3, 2])).toBe(2.5);
    expect(median([])).toBeNull();
  });

  it('этапы считаются по завершённым рейсам', () => {
    const summary = summarizeTurnaround([visit({ id: '1' }), visit({ id: '2', status: 'processing' })]);
    expect(summary.trips).toBe(1);
    expect(summary.onSiteMedianMin).toBe(34);
    expect(summary.stages.map((s) => [s.stage, s.medianMin])).toEqual([
      ['parking', 10],
      ['gateToScale', 4],
      ['toPoint', 6],
      ['processing', 20],
      ['scaleToExit', 4],
    ]);
  });
});

describe('visitsTable', () => {
  const visits = [
    visit({
      id: '1',
      plate: '111AAA09',
      weights: {
        firstKg: 1,
        secondKg: 1,
        netKg: 20_000,
        diffKg: 800,
        diffPct: 4,
        toleranceKg: 200,
        verdict: 'critical',
      },
    }),
    visit({ id: '2', plate: '222BBB09', channel: 'walk_in', status: 'weigh_in' }),
    visit({
      id: '3',
      plate: '333CCC09',
      weights: {
        firstKg: 1,
        secondKg: 1,
        netKg: 25_000,
        diffKg: -50,
        diffPct: -0.2,
        toleranceKg: 200,
        verdict: 'ok',
      },
    }),
  ];

  it('считает рейсы по фильтрам', () => {
    expect(countByFilter(visits)).toEqual({ all: 3, completed: 2, onSite: 1, discrepancy: 1, walkIn: 1 });
  });

  it('ищет по номеру машины с пробелами и кириллицей', () => {
    expect(
      selectVisits(visits, 'all', '222 ввв', { key: 'number', direction: 'asc' }).map((v) => v.id),
    ).toEqual(['2']);
  });

  it('сортирует по модулю расхождения, пустые — в конце', () => {
    const ids = selectVisits(visits, 'all', '', { key: 'diff', direction: 'desc' }).map((v) => v.id);
    expect(ids).toEqual(['1', '3', '2']);
  });
});

describe('cusum', () => {
  it('переводит % от заявленного (контракт отчёта) в сигмы: σ = 0,5 %', () => {
    // Реальный пример из отчёта: 1,37 % — это 2,74σ, больше половины пути к тревоге.
    expect(cusumSigmas(1.37)).toBeCloseTo(2.74);
    expect(cusumAlarmShare(1.37)).toBeCloseTo(2.74 / CUSUM_ALARM_SIGMAS);
  });

  it('у порога тревоги шкала полная, отрицательных и лишних значений нет', () => {
    expect(cusumAlarmShare(2.5)).toBe(1);
    expect(cusumAlarmShare(4)).toBe(1);
    expect(cusumSigmas(-0.1)).toBe(0);
  });
});

describe('kpi', () => {
  const period = { from: T0, to: T0 + 12 * 60 * MINUTE };
  const weighedAt = (weigh1At: number | null, id: string) =>
    visit({ id, times: { ...visit({ id }).times, weigh1At } });

  it('ожидание у ворот измерено, только если за период было первое взвешивание', () => {
    expect(hasGateWaitSample([], period)).toBe(false);
    expect(hasGateWaitSample([weighedAt(null, '1')], period)).toBe(false);
    expect(hasGateWaitSample([weighedAt(T0 - MINUTE, '2')], period)).toBe(false);
    expect(hasGateWaitSample([weighedAt(T0 + 14 * MINUTE, '3')], period)).toBe(true);
  });
});
