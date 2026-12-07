import { describe, expect, it } from 'vitest';
import { createRng } from '../../src/domain/stats';
import {
  checkTare,
  checkWeighing,
  classifyDiscrepancy,
  computeNet,
  cusumReference,
  cusumStep,
  detectStableWeight,
  initialCusumState,
  needsReweigh,
  stabilityTimedOut,
  weightTolerance,
  type CusumAlarm,
  type CusumState,
  type ScaleSample,
} from '../../src/domain/weight';
import { at } from './fixtures';

const LIMESTONE = { tolerancePct: 1.0, toleranceKg: 150 };

describe('нетто и вердикт', () => {
  it('привоз: брутто первым; вывоз: тара первой', () => {
    expect(computeNet('inbound', 37_000, 12_000)).toEqual({ grossKg: 37_000, tareKg: 12_000, netKg: 25_000 });
    expect(computeNet('outbound', 12_000, 37_000)).toEqual({
      grossKg: 37_000,
      tareKg: 12_000,
      netKg: 25_000,
    });
  });

  it('допуск — max(кг, %): 25 т известняка → 250 кг, 5 т → 150 кг', () => {
    expect(weightTolerance(LIMESTONE, 25_000)).toBe(250);
    expect(weightTolerance(LIMESTONE, 5_000)).toBe(150);
  });

  it('ok ≤ tol < warning ≤ 2·tol < critical', () => {
    expect(classifyDiscrepancy(25_000, 24_800, 250).verdict).toBe('ok');
    expect(classifyDiscrepancy(25_000, 24_600, 250).verdict).toBe('warning');
    const critical = classifyDiscrepancy(25_000, 24_400, 250);
    expect(critical).toEqual({ diffKg: 600, diffPct: 2.4, verdict: 'critical' });
    // Перевес тоже расхождение.
    expect(classifyDiscrepancy(25_000, 25_600, 250).verdict).toBe('critical');
  });

  it('полная проверка: вердикт, задержка на выезде, перегруз', () => {
    const check = checkWeighing({
      direction: 'inbound',
      firstKg: 41_200,
      secondKg: 16_600,
      declaredNetKg: 25_600,
      material: LIMESTONE,
      maxGrossKg: 40_000,
    });
    expect(check.netKg).toBe(24_600);
    expect(check.verdict).toBe('critical');
    expect(check.hold).toBe(true);
    expect(check.overloadKg).toBe(1_200);
    expect(check.toleranceKg).toBe(256);
  });

  it('без накладной сверять не с чем; перепутанные взвешивания — оператору', () => {
    const noWaybill = checkWeighing({
      direction: 'inbound',
      firstKg: 37_000,
      secondKg: 12_000,
      declaredNetKg: null,
      material: LIMESTONE,
      maxGrossKg: null,
    });
    expect(noWaybill.verdict).toBeNull();
    expect(noWaybill.hold).toBe(false);
    const swapped = checkWeighing({
      direction: 'inbound',
      firstKg: 12_000,
      secondKg: 37_000,
      declaredNetKg: 25_000,
      material: LIMESTONE,
      maxGrossKg: null,
    });
    expect(swapped.inconsistent).toBe(true);
    expect(swapped.hold).toBe(true);
  });
});

describe('аномалия тары', () => {
  const history = [12_000, 12_050, 11_980, 12_020, 12_010, 11_990];

  it('тара на выезде заметно ниже обычной — слив балласта, против завода', () => {
    const check = checkTare('inbound', 11_500, history);
    expect(check).toMatchObject({ anomalous: true, code: 'tare_low_on_exit', againstPlant: true });
    expect(check.z!).toBeLessThan(-3.5);
  });

  it('вывоз: тара на въезде выше обычной — тоже против завода', () => {
    expect(checkTare('outbound', 12_600, history)).toMatchObject({
      code: 'tare_high_on_entry',
      againstPlant: true,
    });
  });

  it('обычный разброс и короткая история — не аномалия', () => {
    expect(checkTare('inbound', 12_060, history).anomalous).toBe(false);
    expect(checkTare('inbound', 9_000, [12_000, 12_010]).anomalous).toBe(false);
  });

  it('большой z, но разница меньше max(150 кг, 1 %) — не аномалия', () => {
    const tight = [12_000, 12_000, 12_000, 12_000, 12_000];
    const check = checkTare('inbound', 11_900, tight);
    expect(Math.abs(check.z!)).toBeGreaterThan(3.5);
    expect(check.anomalous).toBe(false);
  });
});

describe('CUSUM по поставщику', () => {
  /** Рейсы 25 т: накладная = факт·(1 + приписка + шум ±0.2 %), весы ±20 кг. */
  function deliveries(seed: number, n: number, bias: number) {
    const rng = createRng(seed);
    return Array.from({ length: n }, (_, i) => {
      const trueKg = 25_000 + rng.uniform(-1_000, 1_000);
      return {
        at: at('08:00') + i * 600_000,
        declaredKg: Math.round(trueKg * (1 + bias + rng.uniform(-0.002, 0.002))),
        netKg: Math.round(trueKg + rng.uniform(-20, 20)),
        priceKztPerT: 4_500,
      };
    });
  }

  function run(seq: ReturnType<typeof deliveries>): {
    alarms: { index: number; alarm: CusumAlarm }[];
    state: CusumState;
  } {
    let state = initialCusumState();
    const alarms: { index: number; alarm: CusumAlarm }[] = [];
    seq.forEach((d, index) => {
      const step = cusumStep(state, d);
      state = step.state;
      if (step.alarm) alarms.push({ index, alarm: step.alarm });
    });
    return { alarms, state };
  }

  it('приписка +0.6 % ловится не позже 12-го рейса с оценкой сдвига и потерь', () => {
    for (let seed = 1; seed <= 50; seed++) {
      const { alarms } = run(deliveries(seed, 30, 0.006));
      expect(alarms.length).toBeGreaterThan(0);
      const first = alarms[0]!;
      expect(first.index + 1).toBeLessThanOrEqual(12);
      expect(first.alarm.shiftPct).toBeGreaterThan(0.4);
      expect(first.alarm.shiftPct).toBeLessThan(0.8);
      expect(first.alarm.kgLost).toBeGreaterThan(100 * first.alarm.trips);
      expect(first.alarm.kzt).toBeCloseTo((first.alarm.kgLost / 1000) * 4_500, 6);
    }
  });

  it('300 честных рейсов — ни одной ложной тревоги', () => {
    for (let seed = 101; seed <= 120; seed++) {
      const { alarms, state } = run(deliveries(seed, 300, 0));
      expect(alarms).toEqual([]);
      expect(state.trips).toBe(300);
    }
  });

  it('после тревоги накопление сбрасывается', () => {
    const { alarms, state } = run(deliveries(7, 9, 0.02));
    expect(alarms.length).toBeGreaterThan(0);
    expect(state.lastAlarmAt).not.toBeNull();
  });

  it('опорные значения: мало данных — σ по умолчанию 0.5 %; много — робастная с нижней границей', () => {
    expect(cusumReference([0.001, 0.002])).toEqual({ mu0: 0, sigma: 0.005 });
    const rng = createRng(3);
    const ratios = Array.from({ length: 50 }, () => 0.003 + rng.uniform(-0.0001, 0.0001));
    const ref = cusumReference(ratios);
    expect(ref.mu0).toBeCloseTo(0.003, 3);
    expect(ref.sigma).toBe(0.002);
  });
});

describe('стабилизация веса', () => {
  /** Отсчёты 10 Гц: заезд (рост), затем «дрожание» вокруг уровня. */
  function samples(
    holdS: number,
    jitterKg: number,
    levelKg = 25_000,
    extra: Partial<ScaleSample> = {},
  ): ScaleSample[] {
    const out: ScaleSample[] = [];
    const rng = createRng(5);
    let t = 0;
    for (let i = 0; i < 20; i++, t += 100) out.push({ at: t, kg: (levelKg * i) / 20, ...extra });
    for (let i = 0; i < holdS * 10; i++, t += 100)
      out.push({ at: t, kg: levelKg + rng.uniform(-jitterKg, jitterKg), ...extra });
    return out;
  }

  it('устойчиво 5 с при дрожании ±8 кг — вес = медиана окна, округлённая до 20 кг', () => {
    const result = detectStableWeight(samples(6, 8));
    expect(result).toMatchObject({ stable: true, kg: 25_000, reason: 'ok' });
    expect(result.heldMs).toBeGreaterThanOrEqual(2000);
  });

  it('устойчивость держится меньше 2 с — ещё не фиксируем', () => {
    const result = detectStableWeight(samples(4, 8));
    expect(result.stable).toBe(false);
    expect(result.reason).toBe('not_held');
  });

  it('качается ±60 кг — неустойчиво; пустая платформа; терминал против; нет данных', () => {
    expect(detectStableWeight(samples(6, 60)).reason).toBe('unstable');
    expect(detectStableWeight(samples(6, 2, 500)).reason).toBe('too_light');
    expect(detectStableWeight(samples(6, 8, 25_000, { terminalStable: false })).reason).toBe(
      'terminal_unstable',
    );
    expect(detectStableWeight([]).reason).toBe('no_samples');
  });

  it('перевзвесить при расхождении > 2 делений; минута без устойчивости — оператору', () => {
    expect(needsReweigh(25_000, 25_040)).toBe(false);
    expect(needsReweigh(25_000, 25_060)).toBe(true);
    expect(stabilityTimedOut(0, 59_000)).toBe(false);
    expect(stabilityTimedOut(0, 60_000)).toBe(true);
  });
});
