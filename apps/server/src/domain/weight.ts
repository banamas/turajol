/**
 * Проверка веса (research 3.1–3.5): нетто по направлению, допуск материала и вердикт,
 * перегруз, аномалия тары, CUSUM систематических приписок поставщика и детектор стабилизации.
 *
 * Знак расхождения: Δ = заявлено − нетто. Для привоза Δ > 0 — недовоз: завод платит за вес,
 * которого не получил. diffPct — в процентах от заявленного (как в VisitWeightsDTO).
 */
import type { Direction, WeightVerdict } from '@tz/shared';
import { DEFAULT_PARAMS, type CusumParams, type WeightParams } from './params';
import { clamp, MAD_TO_SIGMA, mad, mean, median, robustSigma, roundTo, stdDev } from './stats';

// ───────────────────────────── Нетто и вердикт ─────────────────────────────

export interface NetWeight {
  readonly grossKg: number;
  readonly tareKg: number;
  readonly netKg: number;
}

/**
 * Привоз: брутто на въезде (первое), тара на выезде (второе).
 * Вывоз: тара на въезде (первое), брутто на выезде (второе).
 */
export function computeNet(direction: Direction, firstKg: number, secondKg: number): NetWeight {
  const [grossKg, tareKg] = direction === 'inbound' ? [firstKg, secondKg] : [secondKg, firstKg];
  return { grossKg, tareKg, netKg: grossKg - tareKg };
}

export interface MaterialTolerance {
  /** Допуск в процентах от заявленного (1.0 = 1 %). */
  readonly tolerancePct: number;
  /** Минимальный допуск, кг (две погрешности весов в эксплуатации). */
  readonly toleranceKg: number;
}

/** tol = max(abs_kg, pct·declared). */
export function weightTolerance(m: MaterialTolerance, declaredKg: number): number {
  return Math.max(m.toleranceKg, (m.tolerancePct / 100) * Math.abs(declaredKg));
}

export interface Discrepancy {
  readonly diffKg: number;
  readonly diffPct: number;
  readonly verdict: WeightVerdict;
}

/** |Δ| ≤ tol — ok; ≤ 2·tol — warning (проверка, машину не держим); больше — critical (держим на выезде). */
export function classifyDiscrepancy(
  declaredKg: number,
  netKg: number,
  toleranceKg: number,
  p: WeightParams = DEFAULT_PARAMS.weight,
): Discrepancy {
  const diffKg = declaredKg - netKg;
  const abs = Math.abs(diffKg);
  const verdict: WeightVerdict =
    abs <= toleranceKg ? 'ok' : abs <= p.criticalMultiplier * toleranceKg ? 'warning' : 'critical';
  return { diffKg, diffPct: declaredKg !== 0 ? (diffKg / declaredKg) * 100 : 0, verdict };
}

export interface WeighingCheckInput {
  readonly direction: Direction;
  readonly firstKg: number;
  readonly secondKg: number;
  /** Нетто по накладной; null — накладной нет (сверять не с чем). */
  readonly declaredNetKg: number | null;
  readonly material: MaterialTolerance;
  /** Допустимая полная масса состава; null — неизвестна. */
  readonly maxGrossKg: number | null;
}

export interface WeighingCheck extends NetWeight {
  readonly diffKg: number | null;
  readonly diffPct: number | null;
  readonly toleranceKg: number | null;
  readonly verdict: WeightVerdict | null;
  /** Превышение допустимой полной массы, кг (0 — нет перегруза). */
  readonly overloadKg: number;
  /** Нетто не положительное — перепутаны взвешивания или направление: нужен оператор. */
  readonly inconsistent: boolean;
  /** Держать на выезде до решения диспетчера. */
  readonly hold: boolean;
}

export function checkWeighing(
  input: WeighingCheckInput,
  p: WeightParams = DEFAULT_PARAMS.weight,
): WeighingCheck {
  const net = computeNet(input.direction, input.firstKg, input.secondKg);
  const overloadKg = input.maxGrossKg === null ? 0 : Math.max(0, net.grossKg - input.maxGrossKg);
  const inconsistent = net.netKg <= 0;
  if (input.declaredNetKg === null) {
    return {
      ...net,
      diffKg: null,
      diffPct: null,
      toleranceKg: null,
      verdict: null,
      overloadKg,
      inconsistent,
      hold: inconsistent,
    };
  }
  const toleranceKg = weightTolerance(input.material, input.declaredNetKg);
  const d = classifyDiscrepancy(input.declaredNetKg, net.netKg, toleranceKg, p);
  return {
    ...net,
    diffKg: d.diffKg,
    diffPct: d.diffPct,
    toleranceKg,
    verdict: d.verdict,
    overloadKg,
    inconsistent,
    hold: inconsistent || d.verdict === 'critical',
  };
}

// ───────────────────────────── Аномалия тары ─────────────────────────────

/**
 * tare_low_on_exit — привоз: тара на выезде ниже обычной (слили воду/балласт на территории) → нетто завышено;
 * tare_high_on_entry — вывоз: тара на въезде выше обычной (остаток груза, балласт) → нетто занижено.
 * Остальные два кода — отклонения, которые играют против водителя, а не завода.
 */
export type TareAnomalyCode =
  'tare_low_on_exit' | 'tare_high_on_exit' | 'tare_low_on_entry' | 'tare_high_on_entry';

export interface TareCheck {
  readonly anomalous: boolean;
  readonly code: TareAnomalyCode | null;
  /** Отклонение не в пользу завода (подозрение на махинацию). */
  readonly againstPlant: boolean;
  readonly z: number | null;
  readonly deltaKg: number | null;
  readonly medianKg: number | null;
  readonly samples: number;
}

/**
 * z = (T − медиана)/(1.4826·MAD + d) по последним 10 тарам машины; аномалия при |z| > 3.5
 * и |T − медиана| > max(150 кг, 1 %). history — прошлые тары, новые в конце.
 */
export function checkTare(
  direction: Direction,
  tareKg: number,
  history: readonly number[],
  p: WeightParams = DEFAULT_PARAMS.weight,
): TareCheck {
  const recent = history.slice(-p.tareHistorySize);
  if (recent.length < p.tareMinHistory) {
    return {
      anomalous: false,
      code: null,
      againstPlant: false,
      z: null,
      deltaKg: null,
      medianKg: null,
      samples: recent.length,
    };
  }
  const med = median(recent);
  const deltaKg = tareKg - med;
  const z = deltaKg / (MAD_TO_SIGMA * mad(recent) + p.divisionKg);
  const minDiff = Math.max(p.tareMinDiffKg, p.tareMinDiffPct * med);
  const anomalous = Math.abs(z) > p.tareZ && Math.abs(deltaKg) > minDiff;
  const when = direction === 'inbound' ? 'exit' : 'entry';
  const code: TareAnomalyCode | null = anomalous ? `tare_${deltaKg < 0 ? 'low' : 'high'}_on_${when}` : null;
  const againstPlant = code === 'tare_low_on_exit' || code === 'tare_high_on_entry';
  return { anomalous, code, againstPlant, z, deltaKg, medianKg: med, samples: recent.length };
}

// ───────────────────────────── CUSUM по поставщику ─────────────────────────────

/** Совпадает по полям с таблицей supplier_stats — сервис хранит его как есть. */
export interface CusumState {
  readonly cusum: number;
  readonly trips: number;
  readonly sumXSinceReset: number;
  readonly nSinceReset: number;
  readonly lastAlarmAt: number | null;
}

export function initialCusumState(): CusumState {
  return { cusum: 0, trips: 0, sumXSinceReset: 0, nSinceReset: 0, lastAlarmAt: null };
}

/** Опорные значения по материалу: μ₀ — общий уровень расхождений (влажность и т.п.), σ — робастная. */
export interface CusumReference {
  readonly mu0: number;
  readonly sigma: number;
}

/** Доля расхождения x = (заявлено − нетто)/заявлено. */
export function discrepancyRatio(declaredKg: number, netKg: number): number {
  return declaredKg > 0 ? (declaredKg - netKg) / declaredKg : 0;
}

/** μ₀ = медиана x по всем поставщикам материала; σ = max(1.4826·MAD, minSigma), пока данных мало — 0.5 %. */
export function cusumReference(
  ratios: readonly number[],
  p: CusumParams = DEFAULT_PARAMS.cusum,
): CusumReference {
  if (ratios.length < p.minSamplesForSigma) return { mu0: 0, sigma: p.defaultSigma };
  return { mu0: median(ratios), sigma: Math.max(p.minSigma, robustSigma(ratios)) };
}

export interface Delivery {
  readonly at: number;
  readonly declaredKg: number;
  readonly netKg: number;
  readonly priceKztPerT: number;
}

export interface CusumAlarm {
  readonly at: number;
  /** Оценка систематического сдвига, % от заявленного. */
  readonly shiftPct: number;
  /** Сколько рейсов накопили сигнал. */
  readonly trips: number;
  /** Оценка недовеса за эти рейсы, кг (по заявленному весу текущего рейса). */
  readonly kgLost: number;
  readonly kzt: number;
}

export interface CusumStep {
  readonly state: CusumState;
  readonly x: number;
  readonly z: number;
  readonly alarm: CusumAlarm | null;
}

/**
 * Шаг одностороннего CUSUM: S = max(0, S + z − k), тревога при S > h и сброс.
 * k = 0.5σ, h = 5σ: ложная тревога ≈ раз в 465 рейсов, сдвиг в 1σ ловится за ≈10 рейсов.
 */
export function cusumStep(
  state: CusumState,
  delivery: Delivery,
  ref: CusumReference = { mu0: 0, sigma: DEFAULT_PARAMS.cusum.defaultSigma },
  p: CusumParams = DEFAULT_PARAMS.cusum,
): CusumStep {
  const x = discrepancyRatio(delivery.declaredKg, delivery.netKg);
  const z = clamp((x - ref.mu0) / ref.sigma, -p.zClamp, p.zClamp);
  const s = Math.max(0, state.cusum + z - p.k);
  const trips = state.trips + 1;
  if (s === 0) {
    return { state: { ...state, cusum: 0, trips, sumXSinceReset: 0, nSinceReset: 0 }, x, z, alarm: null };
  }
  const sumX = state.sumXSinceReset + x;
  const n = state.nSinceReset + 1;
  if (s <= p.h) {
    return { state: { ...state, cusum: s, trips, sumXSinceReset: sumX, nSinceReset: n }, x, z, alarm: null };
  }
  const shift = sumX / n - ref.mu0;
  const kgLost = Math.max(0, shift * delivery.declaredKg * n);
  const alarm: CusumAlarm = {
    at: delivery.at,
    shiftPct: shift * 100,
    trips: n,
    kgLost,
    kzt: (kgLost / 1000) * delivery.priceKztPerT,
  };
  return {
    state: { cusum: 0, trips, sumXSinceReset: 0, nSinceReset: 0, lastAlarmAt: delivery.at },
    x,
    z,
    alarm,
  };
}

// ───────────────────────────── Стабилизация веса ─────────────────────────────

export interface ScaleSample {
  readonly at: number;
  readonly kg: number;
  /** Флаг «стабильно» самого терминала, если он его передаёт. */
  readonly terminalStable?: boolean;
}

export type StabilityReason =
  'ok' | 'no_samples' | 'too_light' | 'unstable' | 'not_held' | 'terminal_unstable';

export interface StabilityResult {
  readonly stable: boolean;
  /** Медиана окна, округлённая до деления d; null — окна нет. */
  readonly kg: number | null;
  /** Сколько уже держится устойчивость, мс. */
  readonly heldMs: number;
  readonly reason: StabilityReason;
}

function windowAt(samples: readonly ScaleSample[], endIdx: number, p: WeightParams): readonly ScaleSample[] {
  const endAt = samples[endIdx]!.at;
  let startIdx = endIdx;
  while (startIdx > 0 && samples[startIdx - 1]!.at > endAt - p.stableWindowMs) startIdx--;
  return samples.slice(startIdx, endIdx + 1);
}

function windowVerdict(win: readonly ScaleSample[], p: WeightParams): StabilityReason {
  const first = win[0];
  const last = win[win.length - 1];
  if (!first || !last) return 'no_samples';
  if (win.length < p.minWindowSamples || last.at - first.at < p.minWindowCoverage * p.stableWindowMs) {
    return 'no_samples';
  }
  const kgs = win.map((s) => s.kg);
  if (mean(kgs) <= p.minLoadKg) return 'too_light';
  if (win.some((s) => s.terminalStable === false)) return 'terminal_unstable';
  const range = Math.max(...kgs) - Math.min(...kgs);
  if (stdDev(kgs) > p.maxStdDivisions * p.divisionKg || range > p.maxRangeDivisions * p.divisionKg)
    return 'unstable';
  return 'ok';
}

/**
 * Вес устойчив, если в окне 3 с: σ ≤ d, размах ≤ 2d, среднее > 1000 кг, терминал не возражает —
 * и так держится не меньше 2 с. samples — отсчёты по возрастанию времени (буфер последних секунд).
 */
export function detectStableWeight(
  samples: readonly ScaleSample[],
  p: WeightParams = DEFAULT_PARAMS.weight,
): StabilityResult {
  if (samples.length === 0) return { stable: false, kg: null, heldMs: 0, reason: 'no_samples' };
  const lastIdx = samples.length - 1;
  const lastWindow = windowAt(samples, lastIdx, p);
  const reason = windowVerdict(lastWindow, p);
  if (reason !== 'ok') return { stable: false, kg: null, heldMs: 0, reason };

  const lastAt = samples[lastIdx]!.at;
  let heldSince = lastAt;
  for (let i = lastIdx - 1; i >= 0; i--) {
    if (windowVerdict(windowAt(samples, i, p), p) !== 'ok') break;
    heldSince = samples[i]!.at;
  }
  const heldMs = lastAt - heldSince;
  const kg = roundTo(median(lastWindow.map((s) => s.kg)), p.divisionKg);
  return heldMs >= p.stableHoldMs
    ? { stable: true, kg, heldMs, reason: 'ok' }
    : { stable: false, kg, heldMs, reason: 'not_held' };
}

/** Два устойчивых показания одной машины разошлись больше чем на 2d — перевзвесить. */
export function needsReweigh(aKg: number, bKg: number, p: WeightParams = DEFAULT_PARAMS.weight): boolean {
  return Math.abs(aKg - bKg) > p.reweighDivisions * p.divisionKg;
}

/** Нет устойчивого веса дольше минуты — передать оператору (ручной ввод с пометкой). */
export function stabilityTimedOut(
  startedAt: number,
  now: number,
  p: WeightParams = DEFAULT_PARAMS.weight,
): boolean {
  return now - startedAt >= p.stableTimeoutMs;
}
