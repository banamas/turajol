import { HOUR, MINUTE } from '@tz/shared';
import { describe, expect, it } from 'vitest';
import type { EtaState } from '../../src/db/schema';
import {
  deadReckonEta,
  driveTimeS,
  effectiveDriverBias,
  effectiveTrafficFactor,
  emptyEtaDTO,
  etaFromDeparture,
  etaFromSchedule,
  initialEtaState,
  isGpsSilent,
  learnFromArrival,
  leaveByAt,
  p80FromWindow,
  probabilityLate,
  toEtaDTO,
  travelModel,
  updateDriverBias,
  updateEtaFromPing,
  updateSpeedProfile,
  withArrivalFloor,
  type EtaContext,
  type EtaEstimate,
  type EtaUpdate,
  type GpsPing,
} from '../../src/domain/eta';
import { haversineM, pointAlongPolyline } from '../../src/domain/geo';
import { DEFAULT_PARAMS } from '../../src/domain/params';
import { at, PLANT_GATE, routeModel, UTC_OFFSET_MIN } from './fixtures';

const ROUTE = routeModel(30);

function ctx(overrides: Partial<EtaContext> = {}): EtaContext {
  return {
    utcOffsetMin: UTC_OFFSET_MIN,
    route: ROUTE,
    destination: PLANT_GATE,
    slotEnd: at('11:00'),
    graceMin: 15,
    driverBias: { bias: 0, n: 0 },
    trafficFactor: null,
    ...overrides,
  };
}

function pingAt(alongM: number, t: number, lonShift = 0): GpsPing {
  const p = pointAlongPolyline(ROUTE.line, alongM);
  return { at: t, lat: p.lat, lon: p.lon + lonShift };
}

/** Прогон машины по маршруту с постоянной скоростью и пингами каждые stepS секунд. */
function drive(c: EtaContext, startAt: number, speedMs: number, stepS: number, pings: number): EtaUpdate {
  let state: EtaState | null = null;
  let last: EtaUpdate | null = null;
  for (let i = 0; i < pings; i++) {
    const t = startAt + i * stepS * 1000;
    const update = updateEtaFromPing(state, pingAt(i * stepS * speedMs, t), c);
    expect(update).not.toBeNull();
    last = update!;
    state = last.state;
  }
  return last!;
}

function expectOrderedWindow(e: EtaEstimate): void {
  expect(e.p10At).toBeLessThanOrEqual(e.at);
  expect(e.at).toBeLessThanOrEqual(e.p80At);
  expect(e.p80At).toBeLessThanOrEqual(e.p90At);
}

describe('модель времени в пути', () => {
  it('P(опоздания) монотонно растёт с ростом прогноза', () => {
    const deadline = at('11:00');
    const start = at('10:00');
    let prev = -1;
    for (let medianMin = 10; medianMin <= 150; medianMin += 5) {
      const p = probabilityLate({ medianS: medianMin * 60, sigma: 0.15 }, start, deadline);
      expect(p).toBeGreaterThanOrEqual(prev);
      prev = p;
    }
    expect(probabilityLate({ medianS: 600, sigma: 0.15 }, start, deadline)).toBeLessThan(0.01);
    expect(probabilityLate({ medianS: 2 * 3600, sigma: 0.15 }, start, deadline)).toBeGreaterThan(0.99);
    expect(probabilityLate({ medianS: 600, sigma: 0.15 }, deadline + 1, deadline)).toBe(1);
  });

  it('время за рулём: 30 км при 50 км/ч ≈ 36 мин; пробки ×2 замедляют только ближние 30 км', () => {
    const base = {
      remainingM: 30_000,
      vEmaMs: null,
      profileKmh: ROUTE.speedProfileKmh,
      startAt: at('09:00'),
      utcOffsetMin: UTC_OFFSET_MIN,
    };
    const free = driveTimeS({ ...base, trafficFactor: null });
    expect(free / 60).toBeCloseTo(36, 0);
    expect(driveTimeS({ ...base, trafficFactor: 2 })).toBeCloseTo(free * 2, 0);
    const far = driveTimeS({ ...base, remainingM: 90_000, trafficFactor: 2 });
    expect(far).toBeCloseTo(free * 2 + driveTimeS({ ...base, remainingM: 60_000, trafficFactor: null }), 0);
  });

  it('измеренная скорость уже едет в пробках — коэффициент делит только профиль маршрута', () => {
    const traffic = 1.4;
    const base = {
      remainingM: 10_000,
      profileKmh: ROUTE.speedProfileKmh,
      startAt: at('09:00'),
      utcOffsetMin: UTC_OFFSET_MIN,
      trafficFactor: traffic,
    };
    // До первой измеренной скорости прогноз — профиль с поправкой на пробки.
    const byProfile = driveTimeS({ ...base, vEmaMs: null });
    // Машина и правда едет «профиль / пробки» — прогноз не должен вырасти, когда появится её скорость
    // (раньше скорость делилась на пробки второй раз, и «Приедете» прыгало на +6 мин).
    const vTrue = ROUTE.speedProfileKmh[9]! / 3.6 / traffic;
    const measured = driveTimeS({ ...base, vEmaMs: vTrue });
    expect(measured).toBeCloseTo(byProfile, 0);
    expect(measured).toBeCloseTo(base.remainingM / vTrue, 0);
  });

  it('коэффициент пробок ограничен и стареет к 1 за 10 минут', () => {
    expect(effectiveTrafficFactor(null, 0)).toBeNull();
    expect(effectiveTrafficFactor(5, 0)).toBe(2);
    expect(effectiveTrafficFactor(0.5, 0)).toBe(0.8);
    expect(effectiveTrafficFactor(1.6, 5 * MINUTE)).toBeCloseTo(1.3, 9);
    expect(effectiveTrafficFactor(1.6, 20 * MINUTE)).toBe(1);
  });

  it('поправка водителя сжимается к нулю при малой истории и ограничена ±25 %', () => {
    expect(effectiveDriverBias({ bias: 0.2, n: 0 })).toBe(0);
    expect(effectiveDriverBias({ bias: 0.2, n: 5 })).toBeCloseTo(0.1, 9);
    expect(effectiveDriverBias({ bias: 0.9, n: 1000 })).toBe(0.25);
    const learned = updateDriverBias({ bias: 0, n: 0 }, [0.3, 0.3, 0.3]);
    expect(learned.n).toBe(3);
    expect(learned.bias).toBeGreaterThan(0.1);
    expect(learned.bias).toBeLessThan(0.3);
  });
});

describe('прогноз по GPS', () => {
  it('машина 50 км/ч: скорость выучена, медиана ≈ остаток пути, окно упорядочено', () => {
    const c = ctx();
    const speed = 50 / 3.6;
    const last = drive(c, at('09:00'), speed, 60, 10);
    const e = last.estimate;
    expect(last.state.vEmaMs).toBeCloseTo(speed, 0);
    const remainingS = (ROUTE.line.totalM - 9 * 60 * speed) / speed;
    expect((e.at - e.computedAt) / 1000).toBeCloseTo(remainingS, -2);
    expectOrderedWindow(e);
    expect(e.source).toBe('gps');
    expect(e.stopKind).toBe('moving');
    expect(last.risk).toBe('on_time');
    expect(last.arrived).toBe(false);
  });

  it('устаревший пинг игнорируется', () => {
    const c = ctx();
    const first = updateEtaFromPing(null, pingAt(0, at('09:00')), c)!;
    expect(updateEtaFromPing(first.state, pingAt(100, at('09:00')), c)).toBeNull();
    expect(updateEtaFromPing(first.state, pingAt(100, at('08:59')), c)).toBeNull();
  });

  it('у ворот — «прибыл»', () => {
    const update = updateEtaFromPing(null, pingAt(ROUTE.line.totalM - 500, at('09:00')), ctx())!;
    expect(update.arrived).toBe(true);
  });

  it('гистерезис: перенос только после двух полных оценок подряд с P > 0.8', () => {
    // До конца окна + льготы 20 минут, а ехать ещё 30 км.
    const c = ctx({ slotEnd: at('09:05') });
    const t0 = at('09:00');
    const u1 = updateEtaFromPing(null, pingAt(0, t0), c)!;
    expect(u1.estimate.pLate).toBeGreaterThan(0.8);
    expect(u1.state.lateStreak).toBe(1);
    expect(u1.risk).toBe('at_risk');
    expect(u1.lateConfirmed).toBe(false);
    // Частый пинг через 5 с — не новая оценка.
    const u2 = updateEtaFromPing(u1.state, pingAt(70, t0 + 5_000), c)!;
    expect(u2.state.lateStreak).toBe(1);
    const u3 = updateEtaFromPing(u2.state, pingAt(800, t0 + 60_000), c)!;
    expect(u3.state.lateStreak).toBe(2);
    expect(u3.lateConfirmed).toBe(true);
    expect(u3.risk).toBe('late');
  });

  it('серия сбрасывается, как только P опускается ниже порога', () => {
    const c = ctx({ slotEnd: at('09:05') });
    const u1 = updateEtaFromPing(null, pingAt(0, at('09:00')), c)!;
    const relaxed = ctx({ slotEnd: at('12:00') });
    const u2 = updateEtaFromPing(u1.state, pingAt(800, at('09:01')), relaxed)!;
    expect(u2.state.lateStreak).toBe(0);
    expect(u2.risk).toBe('on_time');
  });

  it('стоянка на трассе днём: «стоит» через 3 мин, «подозрение на поломку» через 20 мин', () => {
    const c = ctx();
    let state: EtaState | null = null;
    const kinds: string[] = [];
    for (let m = 0; m <= 25; m++) {
      const u: EtaUpdate = updateEtaFromPing(state, pingAt(10_000, at('09:00') + m * MINUTE), c)!;
      state = u.state;
      kinds.push(u.estimate.stopKind);
    }
    expect(kinds[2]).toBe('moving');
    expect(kinds[5]).toBe('stopped');
    expect(kinds[25]).toBe('suspected_breakdown');
  });

  it('ночью долгая стоянка — отдых, а не поломка; у АЗС — плановая остановка', () => {
    const night = ctx({ slotEnd: at('23:59') + 8 * HOUR });
    let state: EtaState | null = null;
    let last: EtaUpdate | null = null;
    for (let m = 0; m <= 70; m += 2) {
      last = updateEtaFromPing(state, pingAt(10_000, at('22:30') + m * MINUTE), night)!;
      state = last.state;
    }
    expect(last!.estimate.stopKind).toBe('night_rest');

    const station = pointAlongPolyline(ROUTE.line, 10_000);
    const withPoi = ctx({ pois: [station] });
    state = null;
    for (let m = 0; m <= 30; m += 2) {
      last = updateEtaFromPing(state, pingAt(10_000, at('09:00') + m * MINUTE), withPoi)!;
      state = last.state;
    }
    expect(last!.estimate.stopKind).toBe('poi_stop');
  });

  it('три пинга далеко от маршрута — расчёт по прямой × 1.3', () => {
    const c = ctx();
    let state: EtaState | null = null;
    let last: EtaUpdate | null = null;
    for (let i = 0; i < 3; i++) {
      // ≈ 1.4 км в сторону от дороги.
      last = updateEtaFromPing(state, pingAt(5_000 + i * 800, at('09:00') + i * MINUTE, 0.02), c)!;
      state = last.state;
    }
    expect(last!.estimate.offRoute).toBe(true);
    const lastPing = pingAt(5_000 + 2 * 800, 0, 0.02);
    expect(last!.estimate.remainingM!).toBeCloseTo(1.3 * haversineM(lastPing, PLANT_GATE), 6);
  });

  it('контрольные точки записываются при пересечении 20 и 5 км', () => {
    const last = drive(ctx({ slotEnd: at('12:00') }), at('09:00'), 50 / 3.6, 60, 33);
    expect(last.state.checkpoints.map((c) => c.distKm)).toEqual([20, 5]);
    for (const cp of last.state.checkpoints) expect(cp.predictedArrivalAt).toBeGreaterThan(cp.at);
  });
});

describe('счисление без GPS', () => {
  it('положение продвигается по профилю, неопределённость растёт', () => {
    const c = ctx();
    const moving = drive(c, at('09:00'), 50 / 3.6, 60, 5);
    const silentAt = moving.state.lastPingAt! + 15 * MINUTE;
    expect(isGpsSilent(moving.state, silentAt)).toBe(true);
    const dr = deadReckonEta(moving.state, silentAt, c)!;
    expect(dr.estimate.deadReckoning).toBe(true);
    expect(dr.estimate.remainingM!).toBeLessThan(moving.estimate.remainingM! - 10_000);
    expect(dr.estimate.sigma).toBeGreaterThan(moving.estimate.sigma);
    expect(dr.estimate.position).not.toBeNull();
    expectOrderedWindow(dr.estimate);
  });

  it('без пингов счислять нечего', () => {
    expect(deadReckonEta(initialEtaState(), at('09:00'), ctx())).toBeNull();
  });

  it('счисление не наращивает гистерезис', () => {
    const c = ctx({ slotEnd: at('09:05') });
    const u1 = updateEtaFromPing(null, pingAt(0, at('09:00')), c)!;
    const dr = deadReckonEta(u1.state, at('09:15'), c)!;
    expect(dr.state.lateStreak).toBe(1);
    expect(dr.lateConfirmed).toBe(false);
  });
});

describe('прогноз без GPS', () => {
  it('«Выехал» с историей: медиана из истории, окно упорядочено', () => {
    const c = ctx({ slotEnd: at('10:30') });
    const departed = at('09:00');
    const e = etaFromDeparture(departed, departed, { historyMinutes: [40, 45, 50, 45, 44] }, c)!;
    expect(e.source).toBe('depart_tap');
    expect((e.at - departed) / MINUTE).toBeCloseTo(45, 0);
    expectOrderedWindow(e);
    expect(e.pLate).toBeLessThan(0.05);
  });

  it('если машина «задержалась» сверх медианы, прогноз сдвигается позже', () => {
    const c = ctx({ slotEnd: at('09:45') });
    const departed = at('09:00');
    const basis = { historyMinutes: [40, 45, 50, 45, 44] };
    const early = etaFromDeparture(departed, departed + 10 * MINUTE, basis, c)!;
    const overdue = etaFromDeparture(departed, departed + 55 * MINUTE, basis, c)!;
    expect(overdue.at).toBeGreaterThan(early.at);
    expect(overdue.at).toBeGreaterThanOrEqual(departed + 55 * MINUTE);
    expect(overdue.pLate!).toBeGreaterThan(early.pLate!);
    expectOrderedWindow(overdue);
  });

  it('без истории — по маршруту, без маршрута — по прямой; без данных — null', () => {
    const viaRoute = travelModel(at('09:00'), {}, ctx())!;
    expect(viaRoute.medianS / 60).toBeCloseTo(36, 0);
    // 30 км строго к югу от ворот.
    const origin = { lat: PLANT_GATE.lat - 30 / 111.195, lon: PLANT_GATE.lon };
    const straight = travelModel(at('09:00'), { origin }, ctx({ route: null }))!;
    expect(straight.sigma).toBe(DEFAULT_PARAMS.eta.fallbackSigma);
    expect(straight.medianS / 60).toBeCloseTo((30 * 1.3 * 60) / 50, 0);
    expect(travelModel(at('09:00'), {}, ctx({ route: null }))).toBeNull();
    expect(etaFromDeparture(at('09:00'), at('09:10'), {}, ctx({ route: null }))).toBeNull();
  });

  it('по расписанию: успевает — прибытие к окну; не успевает даже выехав сейчас — высокий риск', () => {
    const c = ctx({ slotEnd: at('11:30') });
    const relaxed = etaFromSchedule(at('11:00'), at('08:00'), {}, c);
    expect(relaxed.source).toBe('schedule');
    expect(relaxed.at).toBe(at('11:00'));
    expect(relaxed.pLate!).toBeLessThan(0.01);
    expectOrderedWindow(relaxed);

    const tight = etaFromSchedule(at('11:00'), at('11:30'), {}, c);
    expect(tight.at).toBeGreaterThan(at('12:00'));
    expect(tight.pLate!).toBeGreaterThan(0.95);
    expectOrderedWindow(tight);

    const blind = etaFromSchedule(at('11:00'), at('08:00'), {}, ctx({ route: null }));
    expect(blind.pLate).toBeNull();
    expectOrderedWindow(blind);
  });

  it('«выезжайте в» — за P80 пути до начала окна', () => {
    const travel = travelModel(at('09:00'), {}, ctx())!;
    const leave = leaveByAt(at('11:00'), travel);
    expect(leave).toBeLessThan(at('11:00') - travel.medianS * 1000);
  });
});

describe('обучение и DTO', () => {
  it('водитель медленнее прогноза — поправка становится положительной', () => {
    const state: EtaState = {
      ...initialEtaState(),
      checkpoints: [
        { distKm: 20, at: at('09:00'), predictedArrivalAt: at('09:24') },
        { distKm: 5, at: at('09:20'), predictedArrivalAt: at('09:26') },
      ],
    };
    const learned = learnFromArrival(state, at('09:30'), { bias: 0, n: 0 }, 0.0144);
    expect(learned.bias.n).toBe(2);
    expect(learned.bias.bias).toBeGreaterThan(0);
    expect(learned.kappa2).toBeGreaterThan(0.0144);
  });

  it('профиль скорости обновляется по часам рейса', () => {
    const profile = Array.from({ length: 24 }, () => 50);
    const next = updateSpeedProfile(
      profile,
      { startAt: at('09:30'), endAt: at('10:30'), distanceM: 70_000 },
      UTC_OFFSET_MIN,
    );
    expect(next[9]).toBeCloseTo(52, 9);
    expect(next[10]).toBeCloseTo(52, 9);
    expect(next[11]).toBe(50);
    expect(profile[9]).toBe(50);
  });

  it('P80 по медиане и P90 лежит между ними', () => {
    const now = at('09:00');
    const p80 = p80FromWindow(now, at('09:40'), at('10:00'));
    expect(p80).toBeGreaterThan(at('09:40'));
    expect(p80).toBeLessThan(at('10:00'));
    expect(p80FromWindow(now, at('09:40'), null)).toBe(at('09:40'));
  });

  it('DTO: км с одним знаком, «стоит» по виду остановки', () => {
    const update = updateEtaFromPing(null, pingAt(1000, at('09:00')), ctx())!;
    const dto = toEtaDTO(update.estimate);
    expect(dto.source).toBe('gps');
    expect(dto.distanceKm).toBeCloseTo(update.estimate.remainingM! / 1000, 1);
    expect(dto.stopped).toBe(false);
    expect(dto.updatedAt).toBe(at('09:00'));
    expect(emptyEtaDTO()).toMatchObject({ source: 'none', at: null, stopped: false });
  });
});

describe('слова водителя «опаздываю»', () => {
  it('прогноз не раньше сообщённого прибытия; P(опоздания) = 1, если оно за дедлайном', () => {
    const c = ctx({ slotEnd: at('09:30') });
    const estimate = etaFromDeparture(at('08:40'), at('08:40'), {}, c)!;
    expect(estimate.at).toBeLessThan(at('09:30'));

    const floored = withArrivalFloor(estimate, at('10:00'), c);
    expect(floored).toMatchObject({ at: at('10:00'), p10At: at('10:00'), p80At: at('10:00'), p90At: at('10:00'), pLate: 1 });

    const later = withArrivalFloor(estimate, at('10:00'), ctx({ slotEnd: at('10:30') }));
    expect(later.at).toBe(at('10:00'));
    expect(later.pLate).toBe(estimate.pLate);
    // Прошедшая граница ничего не меняет.
    expect(withArrivalFloor(estimate, at('08:00'), c)).toBe(estimate);
  });
});
