/**
 * Движение машины по полилинии маршрута — «истина» мира симуляции.
 *
 * Скорость = профиль маршрута по местному часу × характер водителя × живая волна ÷ пробки,
 * плюс короткие остановки (кафе, заправка, пост). Интегрирование идёт по ячейкам абсолютного
 * времени (15 с): положение машины в момент T одинаково при шаге тиков 250 мс и 10 минут —
 * большой dt не «телепортирует» машину и не теряет приезд или точку поломки внутри шага.
 */
import { DAY, MINUTE } from '@tz/shared';
import { TRUCK_MAX_SPEED_KMH } from '../db/seed/routes';
import { pointAlongPolyline, type PointOnRoute } from '../domain/geo';
import type { Rng } from './random';
import type { SimRoute } from './world';

const CELL_MS = 15_000;
const WAVE_PERIOD_MS = 9 * MINUTE;
const WAVE_AMPLITUDE = 0.06;
/** Ниже не ползём даже в пробке: иначе машина «стоит» и ИИ спрашивает про поломку. */
const MIN_SPEED_MS = 1.5;
/** Выше разрешённой грузовику скорости не едем даже на волне и у лихача. */
const MAX_SPEED_MS = TRUCK_MAX_SPEED_KMH / 3.6;
/** Остановки в пути: в среднем одна на 40 км, 3–8 минут. */
const KM_PER_STOP = 40;
const STOP_MINUTES: readonly [number, number] = [3, 8];
/** Дальше суток в пути в демо-мире не бывает — защита от бесконечного цикла. */
const MAX_TRIP_MS = DAY;

export interface RoadStop {
  /** Пройдено от начала маршрута, м. */
  readonly atM: number;
  readonly durationMs: number;
}

/** Характер поездки: от водителя и случая, фиксируется при выезде. */
export interface DriveProfile {
  /** Множитель скорости водителя (> 1 — быстрее типичного). */
  readonly speedFactor: number;
  /** Фаза волны скорости — чтобы машины не ускорялись синхронно. */
  readonly wavePhase: number;
  readonly stops: readonly RoadStop[];
}

/** Состояние машины на маршруте (меняется функциями этого модуля). */
export interface DriveState {
  /** Пройдено от начала маршрута, м. */
  distanceM: number;
  /** До какого момента проинтегрировано движение. */
  at: number;
  /** Индекс следующей плановой остановки. */
  nextStop: number;
  stoppedUntil: number | null;
  /** Скорость в последней ячейке, м/с (0 — стоит). */
  speedMs: number;
}

export interface DriveEnv {
  readonly utcOffsetMin: number;
  /** «Настоящие» пробки мира симуляции: множитель времени в пути. */
  trafficFactor(routeId: string, at: number): number;
}

export interface DriveOptions {
  /** Остановиться здесь (точка поломки), м от начала маршрута. */
  readonly haltAtM?: number | null;
  /** Множитель скорости сценария «молча опаздывает» (< 1 — медленнее). */
  readonly slowdown?: number;
}

export interface DriveStep {
  /** Доехал до ворот завода в этот момент; null — ещё в пути. */
  readonly arrivedAt: number | null;
  /** Встал в точке haltAtM в этот момент; null — не доехал до неё. */
  readonly haltedAt: number | null;
}

export function planDriveProfile(route: SimRoute, etaBias: number, rng: Rng): DriveProfile {
  const lengthKm = route.line.totalM / 1000;
  const count = Math.floor(lengthKm / KM_PER_STOP + rng.next());
  const stops = Array.from({ length: count }, () => ({
    atM: route.line.totalM * rng.uniform(0.1, 0.9),
    durationMs: Math.round(rng.uniform(STOP_MINUTES[0], STOP_MINUTES[1]) * MINUTE),
  })).sort((a, b) => a.atM - b.atM);
  return { speedFactor: 1 / (1 + etaBias), wavePhase: rng.uniform(0, 2 * Math.PI), stops };
}

export function startDrive(at: number): DriveState {
  return { distanceM: 0, at, nextStop: 0, stoppedUntil: null, speedMs: 0 };
}

/** Скорость в момент at, м/с. */
export function speedAt(
  route: SimRoute,
  profile: DriveProfile,
  env: DriveEnv,
  at: number,
  slowdown = 1,
): number {
  const kmh = route.profileKmh[localHour(at, env.utcOffsetMin)] ?? route.profileKmh[0] ?? 50;
  const wave = 1 + WAVE_AMPLITUDE * Math.sin((2 * Math.PI * at) / WAVE_PERIOD_MS + profile.wavePhase);
  const traffic = Math.max(0.5, env.trafficFactor(route.id, at));
  const v = ((kmh / 3.6) * profile.speedFactor * wave * slowdown) / traffic;
  return Math.min(MAX_SPEED_MS, Math.max(MIN_SPEED_MS, v));
}

/**
 * Проинтегрировать движение до момента to. Скорость постоянна внутри ячейки абсолютного времени,
 * события (остановка, точка поломки, приезд) получают точное время внутри ячейки.
 */
export function advanceDrive(
  state: DriveState,
  route: SimRoute,
  profile: DriveProfile,
  env: DriveEnv,
  to: number,
  options: DriveOptions = {},
): DriveStep {
  const totalM = route.line.totalM;
  const haltAtM = options.haltAtM != null && options.haltAtM > state.distanceM ? options.haltAtM : null;
  while (state.at < to) {
    if (state.stoppedUntil !== null) {
      state.speedMs = 0;
      if (state.stoppedUntil > to) {
        state.at = to;
        break;
      }
      state.at = state.stoppedUntil;
      state.stoppedUntil = null;
      continue;
    }
    const cellStart = Math.floor(state.at / CELL_MS) * CELL_MS;
    const until = Math.min(to, cellStart + CELL_MS);
    const v = speedAt(route, profile, env, cellStart, options.slowdown);
    const stop = profile.stops[state.nextStop];
    const targets = [totalM, stop?.atM ?? Number.POSITIVE_INFINITY, haltAtM ?? Number.POSITIVE_INFINITY];
    const nextEventM = Math.min(...targets);
    const reachAt = state.at + ((nextEventM - state.distanceM) / v) * 1000;
    if (reachAt > until) {
      state.distanceM += (v * (until - state.at)) / 1000;
      state.at = until;
      state.speedMs = v;
      continue;
    }
    state.distanceM = nextEventM;
    state.at = reachAt;
    if (nextEventM === haltAtM) {
      state.speedMs = 0;
      return { arrivedAt: null, haltedAt: reachAt };
    }
    if (nextEventM === totalM) {
      state.speedMs = 0;
      return { arrivedAt: reachAt, haltedAt: null };
    }
    state.nextStop += 1;
    state.stoppedUntil = reachAt + (stop?.durationMs ?? 0);
  }
  return { arrivedAt: null, haltedAt: null };
}

/** Когда машина приедет, если выедет в departAt (без поломок), — так водитель планирует выезд. */
export function estimateArrival(
  route: SimRoute,
  profile: DriveProfile,
  env: DriveEnv,
  departAt: number,
): number {
  const probe = startDrive(departAt);
  const step = advanceDrive(probe, route, profile, env, departAt + MAX_TRIP_MS);
  return step.arrivedAt ?? departAt + MAX_TRIP_MS;
}

/** Когда машина доедет из текущего положения (без поломок) при данном множителе скорости. */
export function estimateArrivalFrom(
  route: SimRoute,
  profile: DriveProfile,
  env: DriveEnv,
  state: DriveState,
  slowdown = 1,
): number {
  const probe: DriveState = { ...state };
  const step = advanceDrive(probe, route, profile, env, state.at + MAX_TRIP_MS, { slowdown });
  return step.arrivedAt ?? state.at + MAX_TRIP_MS;
}

/** Когда выезжать, чтобы приехать к arriveAt: две итерации по времени в пути (оно зависит от часа). */
export function departureFor(
  route: SimRoute,
  profile: DriveProfile,
  env: DriveEnv,
  arriveAt: number,
): number {
  let departAt = arriveAt - route.typicalMinutes * MINUTE;
  for (let i = 0; i < 2; i++)
    departAt = arriveAt - (estimateArrival(route, profile, env, departAt) - departAt);
  return Math.round(departAt);
}

export function positionOf(route: SimRoute, state: DriveState): PointOnRoute {
  return pointAlongPolyline(route.line, state.distanceM);
}

export function remainingM(route: SimRoute, state: DriveState): number {
  return Math.max(0, route.line.totalM - state.distanceM);
}

function localHour(at: number, utcOffsetMin: number): number {
  const minuteOfDay = (((Math.floor(at / MINUTE) + utcOffsetMin) % 1440) + 1440) % 1440;
  return Math.floor(minuteOfDay / 60);
}
