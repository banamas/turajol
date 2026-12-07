/**
 * Прогноз прибытия (research 1.1–1.6).
 *
 * Источники прогноза по убыванию точности:
 *  - 'gps'        — проекция пинга на маршрут, EMA скорости, профиль маршрута по часам, пробки,
 *                   поправка водителя; без пингов дольше 10 мин — счисление по профилю;
 *  - 'depart_tap' — водитель нажал «Выехал»: история рейсов по часу выезда (или профиль маршрута);
 *  - 'schedule'   — машина ещё не выехала: «прибудет к окну, если выедет вовремя».
 *
 * Ошибка прогноза — логнормальная (опоздания скошены вправо): медиана, окно P10–P90 и P(опоздания)
 * относительно конца окна + льготы. Перенос запускается только после lateStreakToConfirm оценок
 * подряд с P > lateP (гистерезис — без «дребезга» туда-обратно).
 *
 * Семантика полей EtaState (форма — в db/schema.ts, смысл — здесь):
 *  - lastAlongM — «координата прогресса» на момент lastPingAt: totalM − remainingM
 *    (без маршрута totalM = 0, то есть −remainingM). Обновляется только на «полных» пингах
 *    (не чаще minPingIntervalS), чтобы скорость считалась по достаточному интервалу;
 *  - stationarySince — с какого момента машина почти не сдвигается;
 *  - lateStreak — сколько полных оценок подряд P(опоздания) > lateP; после переноса визита
 *    сервис обнуляет его (новое окно — новая точка отсчёта);
 *  - checkpoints[].predictedArrivalAt — прогноз БЕЗ поправки водителя: по нему обучается поправка.
 */
import type { EtaDTO, EtaSource } from '@tz/shared';
import { toLocalParts } from '@tz/shared';
import type { EtaState } from '../db/schema';
import {
  haversineM,
  pointAlongPolyline,
  projectOntoPolyline,
  type GeoPoint,
  type PreparedPolyline,
} from './geo';
import { DEFAULT_PARAMS, type EtaParams } from './params';
import {
  clamp,
  ema,
  emaAlpha,
  iqr,
  lognormalCdf,
  lognormalQuantile,
  lognormalQuantileZ,
  median,
  normalCdf,
  Z_P10,
  Z_P80,
  Z_P90,
} from './stats';

const MS_PER_S = 1000;

// ───────────────────────────── Входные модели ─────────────────────────────

/** Маршрут поставщика с обучаемыми параметрами (таблица routes). */
export interface RouteModel {
  readonly line: PreparedPolyline;
  /** 24 значения средней скорости, км/ч, по местному часу. */
  readonly speedProfileKmh: readonly number[];
  readonly kappa2: number;
  readonly stopRateMinPerKm: number;
}

/** Персональная поправка водителя (drivers.etaBias / etaBiasN). */
export interface DriverBias {
  readonly bias: number;
  readonly n: number;
}

export interface EtaContext {
  readonly utcOffsetMin: number;
  readonly route: RouteModel | null;
  /** Ворота завода. */
  readonly destination: GeoPoint;
  /** Радиус зоны прибытия площадки (ГИС-слой), м; не задан — params.arrivalRadiusM. */
  readonly arrivalRadiusM?: number;
  /** Конец окна визита; null — окна нет (режим ожидания), P(опоздания) не считается. */
  readonly slotEnd: number | null;
  readonly graceMin: number;
  readonly driverBias: DriverBias;
  /** Коэффициент пробок на ближайшем участке (см. effectiveTrafficFactor); null — нет интернета. */
  readonly trafficFactor: number | null;
  /** Известные места стоянок: АЗС, кафе, посты — остановка там не похожа на поломку. */
  readonly pois?: readonly GeoPoint[];
}

export interface GpsPing {
  readonly at: number;
  readonly lat: number;
  readonly lon: number;
  /** Скорость по датчику телефона, если есть. */
  readonly speedKmh?: number | null;
}

/** Распределение времени в пути: логнормальное с медианой medianS и σ логарифма. */
export interface TravelModel {
  readonly medianS: number;
  readonly sigma: number;
}

/** На чём основана оценка времени в пути до выезда. */
export interface TravelBasis {
  /** Прошлые рейсы по этому маршруту с выездом в тот же час, мин. */
  readonly historyMinutes?: readonly number[];
  /** Точка отправления — для оценки по прямой, если нет маршрута. */
  readonly origin?: GeoPoint | null;
}

// ───────────────────────────── Результат ─────────────────────────────

export type StopKind = 'moving' | 'stopped' | 'poi_stop' | 'night_rest' | 'suspected_breakdown';
export type LateRisk = 'on_time' | 'at_risk' | 'late';

export interface EtaEstimate {
  readonly source: EtaSource;
  /** Момент, на который сделана оценка. */
  readonly computedAt: number;
  /** Медиана прибытия. */
  readonly at: number;
  readonly p10At: number;
  /** P80 — по нему подбирается новое окно (research 2.5). */
  readonly p80At: number;
  readonly p90At: number;
  readonly sigma: number;
  readonly pLate: number | null;
  readonly remainingM: number | null;
  readonly speedKmh: number | null;
  readonly position: GeoPoint | null;
  readonly trafficFactor: number | null;
  readonly stopKind: StopKind;
  readonly offRoute: boolean;
  /** Пингов давно не было — положение досчитано по профилю маршрута. */
  readonly deadReckoning: boolean;
}

export interface EtaUpdate {
  readonly state: EtaState;
  readonly estimate: EtaEstimate;
  readonly risk: LateRisk;
  /** Опоздание подтверждено гистерезисом — можно перепланировать. */
  readonly lateConfirmed: boolean;
  /** Машина в геозоне завода. */
  readonly arrived: boolean;
}

export function initialEtaState(): EtaState {
  return {
    routeIdx: 0,
    vEmaMs: null,
    offRouteCount: 0,
    stationarySince: null,
    lastPingAt: null,
    lastAlongM: null,
    lateStreak: 0,
    checkpoints: [],
  };
}

// ───────────────────────────── Составные части модели ─────────────────────────────

/** Поправка водителя со сжатием к нулю (мало рейсов — мало доверия) и ограничением ±25 %. */
export function effectiveDriverBias(b: DriverBias, p: EtaParams = DEFAULT_PARAMS.eta): number {
  const shrunk = (b.bias * b.n) / (b.n + p.biasShrinkN);
  return clamp(shrunk, -p.biasClamp, p.biasClamp);
}

/**
 * Коэффициент пробок T_live/T_freeflow с ограничением [0.8, 2.0]; кэш стареет линейно
 * и к trafficTtlMs возвращается к 1. Без данных (нет интернета) — null.
 */
export function effectiveTrafficFactor(
  raw: number | null,
  ageMs: number,
  p: EtaParams = DEFAULT_PARAMS.eta,
): number | null {
  if (raw === null || !Number.isFinite(raw)) return null;
  const f = clamp(raw, p.trafficMin, p.trafficMax);
  const freshness = clamp(1 - ageMs / p.trafficTtlMs, 0, 1);
  return 1 + (f - 1) * freshness;
}

function profileSpeedMs(
  profileKmh: readonly number[] | null,
  at: number,
  utcOffsetMin: number,
  p: EtaParams,
): number {
  const kmh = profileKmh?.[toLocalParts(at, utcOffsetMin).hour];
  const valid = kmh !== undefined && Number.isFinite(kmh) && kmh > 0 ? kmh : p.priorSpeedKmh;
  return valid / 3.6;
}

export interface DriveTimeInput {
  readonly remainingM: number;
  readonly vEmaMs: number | null;
  readonly profileKmh: readonly number[] | null;
  readonly startAt: number;
  readonly utcOffsetMin: number;
  readonly trafficFactor: number | null;
}

/**
 * Время за рулём на остаток пути: интегрируем кусками по 2 км. Текущая скорость (EMA) важна
 * только вблизи (вес e^{−d/15 км}), дальше — профиль маршрута по часу, в котором машина будет
 * на этом куске. Пробки — только на ближайших 30 км и только к профилю: измеренная скорость машины
 * уже едет в этих пробках, второй раз её делить на коэффициент — значит обещать водителю приезд
 * позже настоящего, а прогноз прыгал бы вверх, едва появится EMA скорости.
 */
export function driveTimeS(input: DriveTimeInput, p: EtaParams = DEFAULT_PARAMS.eta): number {
  let t = 0;
  let d = 0;
  while (d < input.remainingM) {
    const step = Math.min(p.chunkM, input.remainingM - d);
    const vProfile = profileSpeedMs(input.profileKmh, input.startAt + t * MS_PER_S, input.utcOffsetMin, p);
    const w = input.vEmaMs === null ? 0 : Math.exp(-d / p.nearTermDecayM);
    const traffic =
      input.trafficFactor !== null && d < p.trafficRangeM
        ? clamp(input.trafficFactor, p.trafficMin, p.trafficMax)
        : 1;
    const vBlend = w * (input.vEmaMs ?? 0) + (1 - w) * (vProfile / traffic);
    t += step / Math.max(p.minSpeedMs, vBlend);
    d += step;
  }
  return t;
}

/** Ожидаемые остановки: λ·D_rem плюс остаток типичной стоянки, если машина стоит сейчас. */
export function expectedStopS(
  remainingM: number,
  stopRateMinPerKm: number,
  stoppedForMs: number | null,
  p: EtaParams = DEFAULT_PARAMS.eta,
): number {
  const planned = stopRateMinPerKm * (remainingM / 1000) * 60;
  const current = stoppedForMs === null ? 0 : Math.max(0, p.medianStopMin * 60 - stoppedForMs / MS_PER_S);
  return planned + current;
}

/** σ логнормали: sqrt(κ² + (σ₀/T)² + (σ_доп/T)²), с ограничением сверху. */
export function travelSigma(
  medianS: number,
  kappa2: number,
  extraAbsSigmaS = 0,
  p: EtaParams = DEFAULT_PARAMS.eta,
): number {
  const t = Math.max(p.minTravelS, medianS);
  const s = Math.sqrt(kappa2 + ((p.sigma0Min * 60) / t) ** 2 + (extraAbsSigmaS / t) ** 2);
  return Math.min(p.maxSigma, s);
}

/** P(прибыть позже дедлайна), если путь начинается в startAt. */
export function probabilityLate(travel: TravelModel, startAt: number, deadline: number): number {
  if (deadline <= startAt) return 1;
  return 1 - lognormalCdf((deadline - startAt) / MS_PER_S, travel.medianS, travel.sigma);
}

export function lateRisk(
  pLate: number | null,
  lateStreak: number,
  p: EtaParams = DEFAULT_PARAMS.eta,
): LateRisk {
  if (lateStreak >= p.lateStreakToConfirm) return 'late';
  if (pLate !== null && pLate > p.atRiskP) return 'at_risk';
  return 'on_time';
}

function deadlineOf(ctx: EtaContext): number | null {
  return ctx.slotEnd === null ? null : ctx.slotEnd + ctx.graceMin * 60 * MS_PER_S;
}

interface ProgressSnapshot {
  readonly at: number;
  readonly remainingM: number;
  readonly vEmaMs: number | null;
  /** Сколько машина уже стоит (null — едет). */
  readonly stoppedForMs: number | null;
  /** Дополнительная абсолютная неопределённость (счисление без GPS), с. */
  readonly extraAbsSigmaS: number;
}

function travelFromProgress(
  s: ProgressSnapshot,
  ctx: EtaContext,
  withBias: boolean,
  p: EtaParams,
): TravelModel {
  const route = ctx.route;
  const drive = driveTimeS(
    {
      remainingM: s.remainingM,
      vEmaMs: s.vEmaMs,
      profileKmh: route?.speedProfileKmh ?? null,
      startAt: s.at,
      utcOffsetMin: ctx.utcOffsetMin,
      trafficFactor: ctx.trafficFactor,
    },
    p,
  );
  const bias = withBias ? effectiveDriverBias(ctx.driverBias, p) : 0;
  const stops = expectedStopS(
    s.remainingM,
    route?.stopRateMinPerKm ?? p.defaultStopRateMinPerKm,
    s.stoppedForMs,
    p,
  );
  const medianS = Math.max(p.minTravelS, drive * (1 + bias) + stops);
  return { medianS, sigma: travelSigma(medianS, route?.kappa2 ?? p.defaultKappa2, s.extraAbsSigmaS, p) };
}

interface EstimateParts {
  readonly source: EtaSource;
  readonly computedAt: number;
  /** Момент времени по квантилю z. */
  readonly quantileAt: (z: number) => number;
  readonly sigma: number;
  readonly pLate: number | null;
  readonly remainingM: number | null;
  readonly speedKmh: number | null;
  readonly position: GeoPoint | null;
  readonly trafficFactor: number | null;
  readonly stopKind: StopKind;
  readonly offRoute: boolean;
  readonly deadReckoning: boolean;
}

function buildEstimate(parts: EstimateParts): EtaEstimate {
  const { quantileAt, ...rest } = parts;
  return {
    ...rest,
    at: Math.round(quantileAt(0)),
    p10At: Math.round(quantileAt(Z_P10)),
    p80At: Math.round(quantileAt(Z_P80)),
    p90At: Math.round(quantileAt(Z_P90)),
  };
}

function travelQuantileAt(startAt: number, travel: TravelModel): (z: number) => number {
  return (z) => startAt + lognormalQuantileZ(travel.medianS, travel.sigma, z) * MS_PER_S;
}

function isNightRestHour(at: number, utcOffsetMin: number, p: EtaParams): boolean {
  const hour = toLocalParts(at, utcOffsetMin).hour;
  return p.nightRestStartHour > p.nightRestEndHour
    ? hour >= p.nightRestStartHour || hour < p.nightRestEndHour
    : hour >= p.nightRestStartHour && hour < p.nightRestEndHour;
}

interface StopFacts {
  readonly at: number;
  readonly stoppedForMs: number;
  /** Где стоит; null — неизвестно (счисление). */
  readonly position: GeoPoint | null;
  /** Смещение от маршрута; null — неизвестно. */
  readonly lateralM: number | null;
  readonly offRoute: boolean;
}

/**
 * Стоянка или поломка (research 1.3). Слот никогда не отменяется автоматически — подозрение
 * на поломку лишь запускает вопрос водителю «[Еду дальше] [Поломка] [Отдыхаю]».
 */
export function classifyStop(f: StopFacts, ctx: EtaContext, p: EtaParams = DEFAULT_PARAMS.eta): StopKind {
  if (f.stoppedForMs < p.stationaryWindowMs) return 'moving';
  const position = f.position;
  if (position && ctx.pois?.some((poi) => haversineM(poi, position) <= p.poiRadiusM)) return 'poi_stop';
  if (isNightRestHour(f.at, ctx.utcOffsetMin, p)) {
    return f.stoppedForMs >= p.nightRestMinMs ? 'night_rest' : 'stopped';
  }
  const onRoad = f.lateralM !== null && f.lateralM <= p.breakdownMaxLateralM && !f.offRoute;
  return f.stoppedForMs >= p.suspectedBreakdownMs && onRoad ? 'suspected_breakdown' : 'stopped';
}

// ───────────────────────────── Обновление по GPS ─────────────────────────────

interface Location {
  readonly remainingM: number;
  /** Координата прогресса: totalM − remainingM (без маршрута — −remainingM). */
  readonly progressM: number;
  readonly routeIdx: number;
  /** Смещение от маршрута; без маршрута считаем 0 (проверить нечем). */
  readonly lateralM: number;
  readonly offRouteCount: number;
  readonly offRoute: boolean;
}

function locate(state: EtaState, ping: GpsPing, ctx: EtaContext, p: EtaParams): Location {
  const route = ctx.route;
  if (!route) {
    const remainingM = haversineM(ping, ctx.destination) * p.detourFactor;
    return {
      remainingM,
      progressM: -remainingM,
      routeIdx: 0,
      lateralM: 0,
      offRouteCount: 0,
      offRoute: false,
    };
  }
  const wasOffRoute = state.offRouteCount >= p.offRoutePings;
  // После съезда с маршрута окно поиска могло «уехать» — ищем по всему маршруту.
  const lastIdx = state.lastAlongM === null || wasOffRoute ? null : state.routeIdx;
  const proj = projectOntoPolyline(route.line, ping, lastIdx, {
    back: p.searchBackSegments,
    ahead: p.searchAheadSegments,
  });
  const lateralOff = proj.lateralM > p.offRouteLateralM;
  const offRouteCount = lateralOff ? state.offRouteCount + 1 : 0;
  const offRoute = offRouteCount >= p.offRoutePings;
  const remainingM = offRoute ? haversineM(ping, ctx.destination) * p.detourFactor : proj.remainingM;
  return {
    remainingM,
    progressM: route.line.totalM - remainingM,
    // Пинг далеко от дороги не сдвигает окно поиска: он мог «прилипнуть» к чужому участку.
    routeIdx: lateralOff ? state.routeIdx : proj.segmentIdx,
    lateralM: proj.lateralM,
    offRouteCount,
    offRoute,
  };
}

function referenceTotalM(ctx: EtaContext): number {
  return ctx.route ? ctx.route.line.totalM : 0;
}

function recordCheckpoints(
  existing: EtaState['checkpoints'],
  prevRemainingM: number,
  remainingM: number,
  at: number,
  rawTravel: TravelModel,
  p: EtaParams,
): EtaState['checkpoints'] {
  const added = p.checkpointsKm
    .filter((km) => prevRemainingM > km * 1000 && remainingM <= km * 1000)
    .filter((km) => !existing.some((c) => c.distKm === km))
    .map((km) => ({ distKm: km, at, predictedArrivalAt: Math.round(at + rawTravel.medianS * MS_PER_S) }));
  return added.length === 0 ? existing : [...existing, ...added];
}

/**
 * Обновить прогноз по новому GPS-пингу. Возвращает null, если пинг не новее последнего
 * учтённого (сеть доставила с опозданием) — состояние в этом случае не меняется.
 */
export function updateEtaFromPing(
  prev: EtaState | null,
  ping: GpsPing,
  ctx: EtaContext,
  p: EtaParams = DEFAULT_PARAMS.eta,
): EtaUpdate | null {
  const state = prev ?? initialEtaState();
  if (state.lastPingAt !== null && ping.at <= state.lastPingAt) return null;

  const loc = locate(state, ping, ctx, p);
  const modeChanged = state.offRouteCount >= p.offRoutePings !== loc.offRoute;
  const dtS = state.lastPingAt === null ? null : (ping.at - state.lastPingAt) / MS_PER_S;
  // «Полный» пинг сдвигает опорную точку; частые промежуточные только уточняют положение.
  const fullUpdate = dtS === null || dtS >= p.minPingIntervalS || modeChanged;
  const progressM = state.lastAlongM === null || modeChanged ? null : loc.progressM - state.lastAlongM;

  let vEmaMs = state.vEmaMs;
  let stationarySince = state.stationarySince;
  if (fullUpdate && dtS !== null && progressM !== null) {
    const vObs = progressM / dtS;
    if (vObs > p.minProgressSpeedMs && vObs <= p.maxSpeedMs) {
      vEmaMs = ema(vEmaMs, vObs, emaAlpha(dtS, p.speedEmaTauS));
    }
    const reportedMoving = ping.speedKmh != null && ping.speedKmh >= p.movingSpeedKmh;
    // «Стоит» = смещение меньше 50 м за 3 мин; на коротких интервалах — не меньше шума GPS.
    const allowanceM = Math.max(p.gpsNoiseM, (p.stationaryRadiusM * dtS * MS_PER_S) / p.stationaryWindowMs);
    const still = !reportedMoving && Math.abs(progressM) < allowanceM;
    stationarySince = still ? (state.stationarySince ?? state.lastPingAt) : null;
  } else if (fullUpdate) {
    stationarySince = null;
  } else if (progressM !== null && Math.abs(progressM) >= p.stationaryRadiusM) {
    stationarySince = null;
  }

  const stoppedForMs = stationarySince === null ? 0 : ping.at - stationarySince;
  const stopped = stoppedForMs >= p.stationaryWindowMs;
  const snapshot: ProgressSnapshot = {
    at: ping.at,
    remainingM: loc.remainingM,
    vEmaMs,
    stoppedForMs: stopped ? stoppedForMs : null,
    extraAbsSigmaS: 0,
  };
  const travel = travelFromProgress(snapshot, ctx, true, p);

  const checkpoints =
    state.lastAlongM === null || modeChanged
      ? state.checkpoints
      : recordCheckpoints(
          state.checkpoints,
          referenceTotalM(ctx) - state.lastAlongM,
          loc.remainingM,
          ping.at,
          travelFromProgress(snapshot, ctx, false, p),
          p,
        );

  const deadline = deadlineOf(ctx);
  const pLate = deadline === null ? null : probabilityLate(travel, ping.at, deadline);
  const overThreshold = pLate !== null && pLate > p.lateP;
  const lateStreak = overThreshold ? state.lateStreak + (fullUpdate ? 1 : 0) : 0;

  const estimate = buildEstimate({
    source: 'gps',
    computedAt: ping.at,
    quantileAt: travelQuantileAt(ping.at, travel),
    sigma: travel.sigma,
    pLate,
    remainingM: loc.remainingM,
    speedKmh: vEmaMs !== null ? vEmaMs * 3.6 : (ping.speedKmh ?? null),
    position: { lat: ping.lat, lon: ping.lon },
    trafficFactor: ctx.trafficFactor,
    stopKind: classifyStop(
      { at: ping.at, stoppedForMs, position: ping, lateralM: loc.lateralM, offRoute: loc.offRoute },
      ctx,
      p,
    ),
    offRoute: loc.offRoute,
    deadReckoning: false,
  });

  const nextState: EtaState = {
    routeIdx: loc.routeIdx,
    vEmaMs,
    offRouteCount: loc.offRouteCount,
    stationarySince,
    lastPingAt: fullUpdate ? ping.at : state.lastPingAt,
    lastAlongM: fullUpdate ? loc.progressM : state.lastAlongM,
    lateStreak,
    checkpoints,
  };
  return {
    state: nextState,
    estimate,
    risk: lateRisk(pLate, lateStreak, p),
    lateConfirmed: lateStreak >= p.lateStreakToConfirm,
    arrived: haversineM(ping, ctx.destination) <= (ctx.arrivalRadiusM ?? p.arrivalRadiusM),
  };
}

/** Сколько метров машина проедет по профилю маршрута за durationMs, начиная с fromAt. */
function profileDistanceM(ctx: EtaContext, fromAt: number, durationMs: number, p: EtaParams): number {
  const stepMs = 10 * 60 * MS_PER_S;
  let distance = 0;
  for (let t = 0; t < durationMs; t += stepMs) {
    const dt = Math.min(stepMs, durationMs - t);
    distance +=
      profileSpeedMs(ctx.route?.speedProfileKmh ?? null, fromAt + t, ctx.utcOffsetMin, p) * (dt / MS_PER_S);
  }
  return distance;
}

/**
 * Пересчёт без нового пинга (GPS молчит): положение досчитывается по профилю маршрута от последней
 * точки, неопределённость растёт вдвое быстрее. Стоявшая машина считается стоящей и дальше.
 * Гистерезис здесь не наращивается: счисление — слабое свидетельство, переносить по нему нельзя.
 * Возвращает null, если пингов ещё не было.
 */
export function deadReckonEta(
  state: EtaState,
  now: number,
  ctx: EtaContext,
  p: EtaParams = DEFAULT_PARAMS.eta,
): EtaUpdate | null {
  if (state.lastPingAt === null || state.lastAlongM === null || now <= state.lastPingAt) return null;
  const silenceMs = now - state.lastPingAt;
  const lastRemainingM = Math.max(0, referenceTotalM(ctx) - state.lastAlongM);
  const wasStopped =
    state.stationarySince !== null && state.lastPingAt - state.stationarySince >= p.stationaryWindowMs;
  const remainingM = wasStopped
    ? lastRemainingM
    : Math.max(0, lastRemainingM - profileDistanceM(ctx, state.lastPingAt, silenceMs, p));
  const stoppedForMs = wasStopped && state.stationarySince !== null ? now - state.stationarySince : null;
  const kappa = Math.sqrt(ctx.route?.kappa2 ?? p.defaultKappa2);
  const travel = travelFromProgress(
    {
      at: now,
      remainingM,
      vEmaMs: null,
      stoppedForMs,
      extraAbsSigmaS: p.silenceSigmaFactor * kappa * (silenceMs / MS_PER_S),
    },
    ctx,
    true,
    p,
  );

  const deadline = deadlineOf(ctx);
  const pLate = deadline === null ? null : probabilityLate(travel, now, deadline);
  const lateStreak = pLate !== null && pLate > p.lateP ? state.lateStreak : 0;
  const position = ctx.route ? pointAlongPolyline(ctx.route.line, ctx.route.line.totalM - remainingM) : null;

  const estimate = buildEstimate({
    source: 'gps',
    computedAt: now,
    quantileAt: travelQuantileAt(now, travel),
    sigma: travel.sigma,
    pLate,
    remainingM,
    speedKmh: null,
    position: position ? { lat: position.lat, lon: position.lon } : null,
    trafficFactor: ctx.trafficFactor,
    stopKind: classifyStop(
      { at: now, stoppedForMs: stoppedForMs ?? 0, position: null, lateralM: null, offRoute: false },
      ctx,
      p,
    ),
    offRoute: state.offRouteCount >= p.offRoutePings,
    deadReckoning: true,
  });
  return {
    state: { ...state, lateStreak },
    estimate,
    risk: lateRisk(pLate, lateStreak, p),
    lateConfirmed: lateStreak >= p.lateStreakToConfirm,
    arrived: false,
  };
}

/** Пора ли пересчитать по счислению: GPS молчит дольше порога. */
export function isGpsSilent(state: EtaState, now: number, p: EtaParams = DEFAULT_PARAMS.eta): boolean {
  return state.lastPingAt !== null && now - state.lastPingAt >= p.gpsSilenceMs;
}

// ───────────────────────────── Без GPS: «Выехал» и расписание ─────────────────────────────

/**
 * Модель времени в пути при выезде в departAt (research 1.6):
 * история рейсов этого часа → профиль маршрута → прямая × 1.3 / 50 км/ч. null — данных нет вовсе.
 */
export function travelModel(
  departAt: number,
  basis: TravelBasis,
  ctx: EtaContext,
  p: EtaParams = DEFAULT_PARAMS.eta,
): TravelModel | null {
  const bias = effectiveDriverBias(ctx.driverBias, p);
  const history = basis.historyMinutes ?? [];
  if (history.length >= p.minHistoryTrips) {
    const medianMin = median(history);
    return {
      medianS: Math.max(p.minTravelS, medianMin * 60 * (1 + bias)),
      sigma: clamp(iqr(history) / (1.35 * medianMin), 0.05, p.maxSigma),
    };
  }
  if (ctx.route) {
    return travelFromProgress(
      {
        at: departAt,
        remainingM: ctx.route.line.totalM,
        vEmaMs: null,
        stoppedForMs: null,
        extraAbsSigmaS: 0,
      },
      ctx,
      true,
      p,
    );
  }
  if (basis.origin) {
    const straightS =
      (haversineM(basis.origin, ctx.destination) * p.detourFactor) / (p.fallbackSpeedKmh / 3.6);
    return { medianS: Math.max(p.minTravelS, straightS * (1 + bias)), sigma: p.fallbackSigma };
  }
  return null;
}

/** Время в пути по квантилю z (например, Z_P80), мс. */
export function travelQuantileMs(travel: TravelModel, z: number): number {
  return lognormalQuantileZ(travel.medianS, travel.sigma, z) * MS_PER_S;
}

/**
 * Когда выезжать, чтобы с вероятностью 80 % успеть к началу окна. Этим же моментом
 * определяется запрос «Вы выехали?», если водитель не нажал «Выехал».
 */
export function leaveByAt(slotStart: number, travel: TravelModel): number {
  return Math.round(slotStart - travelQuantileMs(travel, Z_P80));
}

/**
 * Прогноз после нажатия «Выехал». Учитываем, что машина ещё не приехала к now:
 * квантили берутся из условного распределения P(L ≤ x | L > прошло).
 */
export function etaFromDeparture(
  departedAt: number,
  now: number,
  basis: TravelBasis,
  ctx: EtaContext,
  p: EtaParams = DEFAULT_PARAMS.eta,
): EtaEstimate | null {
  const travel = travelModel(departedAt, basis, ctx, p);
  if (!travel) return null;
  const elapsedS = Math.max(0, (now - departedAt) / MS_PER_S);
  const survivalNow = Math.max(1e-9, 1 - lognormalCdf(elapsedS, travel.medianS, travel.sigma));
  const quantileAt = (z: number) => {
    const q = 1 - (1 - normalCdf(z)) * survivalNow;
    const travelS = lognormalQuantile(travel.medianS, travel.sigma, clamp(q, 1e-6, 1 - 1e-6));
    return Math.max(now, departedAt + travelS * MS_PER_S);
  };
  const deadline = deadlineOf(ctx);
  const pLate =
    deadline === null
      ? null
      : deadline <= now
        ? 1
        : clamp(probabilityLate(travel, departedAt, deadline) / survivalNow, 0, 1);
  return buildEstimate({
    source: 'depart_tap',
    computedAt: now,
    quantileAt,
    sigma: travel.sigma,
    pLate,
    remainingM: null,
    speedKmh: null,
    position: null,
    trafficFactor: ctx.trafficFactor,
    stopKind: 'moving',
    offRoute: false,
    deadReckoning: false,
  });
}

/**
 * Прогноз «по расписанию» (машина не выехала): прибытие = max(окно ± разброс, now + путь).
 * P(опоздания) — вероятность не успеть даже при выезде прямо сейчас (нижняя граница).
 * Без модели пути — только окно вокруг начала слота, P(опоздания) неизвестна.
 */
export function etaFromSchedule(
  slotStart: number,
  now: number,
  basis: TravelBasis,
  ctx: EtaContext,
  p: EtaParams = DEFAULT_PARAMS.eta,
): EtaEstimate {
  const travel = travelModel(now, basis, ctx, p);
  const sigmaMs = p.scheduleSigmaMin * 60 * MS_PER_S;
  const scheduleAt = (z: number) => slotStart + z * sigmaMs;
  const quantileAt = travel
    ? (z: number) => Math.max(scheduleAt(z), now + travelQuantileMs(travel, z))
    : scheduleAt;
  const deadline = deadlineOf(ctx);
  const pLate = travel && deadline !== null ? probabilityLate(travel, now, deadline) : null;
  return buildEstimate({
    source: 'schedule',
    computedAt: now,
    quantileAt,
    sigma: travel?.sigma ?? 0,
    pLate,
    remainingM: ctx.route?.line.totalM ?? null,
    speedKmh: null,
    position: null,
    trafficFactor: ctx.trafficFactor,
    stopKind: 'moving',
    offRoute: false,
    deadReckoning: false,
  });
}

/**
 * P80 по сохранённым медиане и P90 (в БД P80 не хранится): в логнормальной модели
 * ln(P80 − now) лежит между ln(медианы) и ln(P90) в пропорции z80/z90.
 */
/**
 * P(опоздания) с учётом слов водителя «приеду не раньше floorAt»: прибытие = max(T, floorAt),
 * поэтому P(max(T, floorAt) > дедлайна) = 1, если floorAt уже за дедлайном, иначе прежняя.
 */
export function pLateWithFloor(pLate: number | null, floorAt: number | null, deadline: number | null): number | null {
  if (pLate === null || floorAt === null || deadline === null) return pLate;
  return floorAt > deadline ? 1 : pLate;
}

/**
 * Водитель сам сообщил об опоздании — прогноз не может быть оптимистичнее его слов
 * (иначе ИИ предлагал бы ему только что освобождённое им же окно). Квантили max(T, floorAt)
 * равны max(квантиль T, floorAt); прошедшая граница (floorAt ≤ сейчас) ничего не меняет.
 */
export function withArrivalFloor(estimate: EtaEstimate, floorAt: number | null, ctx: EtaContext): EtaEstimate {
  if (floorAt === null || floorAt <= estimate.p10At) return estimate;
  return {
    ...estimate,
    at: Math.max(estimate.at, floorAt),
    p10At: floorAt,
    p80At: Math.max(estimate.p80At, floorAt),
    p90At: Math.max(estimate.p90At, floorAt),
    pLate: pLateWithFloor(estimate.pLate, floorAt, deadlineOf(ctx)),
  };
}

export function p80FromWindow(now: number, at: number, p90At: number | null): number {
  if (p90At === null || at <= now || p90At <= at) return Math.max(at, p90At ?? at);
  const sigma = Math.log((p90At - now) / (at - now)) / Z_P90;
  return Math.round(now + (at - now) * Math.exp(Z_P80 * sigma));
}

// ───────────────────────────── DTO ─────────────────────────────

export function toEtaDTO(e: EtaEstimate): EtaDTO {
  return {
    at: e.at,
    p10At: e.p10At,
    p90At: e.p90At,
    pLate: e.pLate === null ? null : Math.round(e.pLate * 1000) / 1000,
    distanceKm: e.remainingM === null ? null : Math.round(e.remainingM / 100) / 10,
    speedKmh: e.speedKmh === null ? null : Math.round(e.speedKmh),
    lat: e.position?.lat ?? null,
    lon: e.position?.lon ?? null,
    source: e.source,
    trafficFactor: e.trafficFactor,
    stopped: e.stopKind !== 'moving',
    updatedAt: e.computedAt,
  };
}

export function emptyEtaDTO(): EtaDTO {
  return {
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
  };
}

// ───────────────────────────── Обучение ─────────────────────────────

/** b ← (1 − α)·b + α·ρ для каждой контрольной точки; ρ = факт/прогноз − 1 (с отсечением выбросов). */
export function updateDriverBias(
  b: DriverBias,
  rhos: readonly number[],
  p: EtaParams = DEFAULT_PARAMS.eta,
): DriverBias {
  let bias = b.bias;
  let n = b.n;
  for (const rho of rhos) {
    if (!Number.isFinite(rho)) continue;
    const r = clamp(rho, -p.biasRhoClamp, p.biasRhoClamp);
    bias = clamp((1 - p.biasAlpha) * bias + p.biasAlpha * r, -2 * p.biasClamp, 2 * p.biasClamp);
    n += 1;
  }
  return { bias, n };
}

/** κ² ← (1 − α)·κ² + α·(ln(T_факт/T_прогноз))². */
export function updateKappa2(
  kappa2: number,
  logRatios: readonly number[],
  p: EtaParams = DEFAULT_PARAMS.eta,
): number {
  let k = kappa2;
  for (const lr of logRatios) {
    if (Number.isFinite(lr)) k = (1 - p.kappa2Alpha) * k + p.kappa2Alpha * lr * lr;
  }
  return k;
}

/**
 * Обучение после прибытия: поправка водителя по контрольным точкам (прогноз без поправки
 * против факта) и κ² маршрута (прогноз с поправкой против факта).
 */
export function learnFromArrival(
  state: EtaState,
  arrivedAt: number,
  bias: DriverBias,
  kappa2: number,
  p: EtaParams = DEFAULT_PARAMS.eta,
): { bias: DriverBias; kappa2: number } {
  const bEff = effectiveDriverBias(bias, p);
  const rhos: number[] = [];
  const logRatios: number[] = [];
  for (const cp of state.checkpoints) {
    const predictedRaw = cp.predictedArrivalAt - cp.at;
    const actual = arrivedAt - cp.at;
    if (predictedRaw <= 0 || actual <= 0) continue;
    rhos.push(actual / predictedRaw - 1);
    logRatios.push(Math.log(actual / (predictedRaw * (1 + bEff))));
  }
  return { bias: updateDriverBias(bias, rhos, p), kappa2: updateKappa2(kappa2, logRatios, p) };
}

export interface CompletedTrip {
  readonly startAt: number;
  readonly endAt: number;
  readonly distanceM: number;
}

/**
 * Профиль скорости маршрута: profile[h] ← 0.9·profile[h] + 0.1·v_рейса для каждого
 * местного часа, который рейс захватил. Возвращает новый массив из 24 значений.
 */
export function updateSpeedProfile(
  profileKmh: readonly number[],
  trip: CompletedTrip,
  utcOffsetMin: number,
  p: EtaParams = DEFAULT_PARAMS.eta,
): number[] {
  const out = Array.from({ length: 24 }, (_, h) => {
    const v = profileKmh[h];
    return v !== undefined && Number.isFinite(v) && v > 0 ? v : p.priorSpeedKmh;
  });
  const durationH = (trip.endAt - trip.startAt) / 3_600_000;
  if (durationH <= 0 || trip.distanceM <= 0) return out;
  const vKmh = trip.distanceM / 1000 / durationH;
  const hours = new Set<number>();
  for (let t = trip.startAt; t < trip.endAt; t += 3_600_000) hours.add(toLocalParts(t, utcOffsetMin).hour);
  hours.add(toLocalParts(trip.endAt - 1, utcOffsetMin).hour);
  for (const h of hours) out[h] = (1 - p.profileAlpha) * out[h]! + p.profileAlpha * vKmh;
  return out;
}
