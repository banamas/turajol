/**
 * Симулятор весового терминала: 10 показаний в секунду реального времени.
 * Симулятор демо ставит/убирает машину (placeLoad/removeLoad), тесты и демо-сценарии
 * могут внести неисправность: дрейф нуля, сдвиг (пульт-«подкрутка» в цепи датчиков), обрыв связи,
 * перекрытый ИК-луч, колесо крайней оси на краю платформы (луч перекрыт и вес занижен — часть
 * нагрузки оси на земле: так выглядит схема обмана «ось мимо весов»).
 *
 * Вместе с весом терминал отдаёт датчики платформы: шесть тензодатчиков (сумма = вес на табло
 * с точностью до шума, раскладка — по осям машины, axle-loads.ts) и ИК-лучи въезда и выезда,
 * которые машина перекрывает ~1,2 с физического времени, пока заезжает или съезжает.
 */
import type { PlatformBeam } from '@tz/shared';
import type { Clock } from '../../core/clock';
import { AdapterError } from '../errors';
import type { AdapterLogger, PlatformSensors, ScaleReading, ScaleTerminal, Unsubscribe } from '../types';
import { Emitter } from '../util/emitter';
import { hashString, mulberry32, uniform, type Rng } from '../util/random';
import { CELL_COUNT, PLATFORM_LENGTH_M, UNIFORM_LOAD, cellShares, type AxleLayout } from './axle-loads';
import { LOAD_DYNAMICS, loadSignalKg, sensorNoiseKg, type LoadStep } from './load-dynamics';
import { TerminalDisplay } from './terminal-display';

export type ScaleFault =
  /** Медленный уход показаний (ползучесть датчиков, температура). */
  | { kind: 'drift'; kgPerSec: number }
  /** Постоянный сдвиг — так выглядит радио-пульт, подкручивающий ноль. */
  | { kind: 'offset'; kg: number }
  /** Терминал перестал отвечать. */
  | { kind: 'offline' }
  /** Луч перекрыт постоянно: машина стоит не целиком (ось на краю платформы). */
  | { kind: 'beam_blocked'; beam: PlatformBeam }
  /**
   * Колесо крайней оси на краю: у въезда — задняя ось, у выезда — передняя. Луч перекрыт, половина
   * нагрузки этой оси — на земле: табло показывает меньше, датчики у края — разгружены.
   */
  | { kind: 'axle_off'; beam: PlatformBeam };

export interface SimScaleOptions {
  id: string;
  clock: Clock;
  log: AdapterLogger;
  rng?: Rng;
  /** Время физики платформы (реальное или умеренно ускоренное PhysicsClock в демо). */
  realNow?: () => number;
  periodMs?: number;
  divisionKg?: number;
}

interface ActiveFault {
  fault: ScaleFault;
  since: number;
}

/** Сколько физического времени машина перекрывает луч въезда/выезда при заезде/съезде, мс. */
export const PLATFORM_BEAM_MS = 1_200;
/** Нагрузка, начиная с которой на платформе машина (а не мусор и снег), кг. */
const OCCUPIED_KG = 500;
/** Шум отдельного тензодатчика, ±кг. */
const CELL_NOISE_KG = 3;
/** Насколько смещена машина от центра в начале заезда / в конце съезда, м. */
const DRIVE_SHIFT_M = 6;
/** Какая доля нагрузки оси «на краю» приходится на землю, а не на платформу. */
const AXLE_OFF_GROUND_SHARE = 0.5;

export class SimScaleTerminal implements ScaleTerminal {
  readonly kind = 'sim';
  readonly id: string;
  private step: LoadStep;
  /** Полная масса того, что стоит на платформе (без учёта колеса на краю), кг. */
  private loadKg = 0;
  /** Развесовка машины на платформе (или той, что только что съехала). */
  private axles: AxleLayout = UNIFORM_LOAD;
  private faults: ActiveFault[] = [];
  private timer: NodeJS.Timeout | null = null;
  private lastReading: ScaleReading | null = null;
  private readonly display: TerminalDisplay;
  private readonly readings: Emitter<ScaleReading>;
  private readonly onlineChanges: Emitter<boolean>;
  private readonly clock: Clock;
  private readonly rng: Rng;
  /** Отдельный генератор шума датчиков: поток шума веса остаётся прежним. */
  private readonly cellRng: Rng;
  private readonly realNow: () => number;
  private readonly periodMs: number;
  private timeScale = 1;

  constructor(options: SimScaleOptions) {
    this.id = options.id;
    this.clock = options.clock;
    this.rng = options.rng ?? mulberry32(Date.now());
    this.cellRng = mulberry32(hashString(options.id));
    this.realNow = options.realNow ?? Date.now;
    this.periodMs = options.periodMs ?? 100;
    this.display = new TerminalDisplay(options.divisionKg ?? 20);
    this.readings = new Emitter(options.log, `scale.${options.id}.reading`);
    this.onlineChanges = new Emitter(options.log, `scale.${options.id}.online`);
    this.step = { fromKg: 0, toKg: 0, startedAt: this.realNow() };
  }

  start(): void {
    if (this.timer) return;
    this.timer = setInterval(() => this.sample(), this.periodMs / this.timeScale);
    this.timer.unref();
  }

  /**
   * Ускорение физики в k раз (демо): опрос учащается в k раз, чтобы на единицу времени физики
   * приходилось столько же показаний, сколько у настоящего терминала (10 Гц).
   */
  setTimeScale(k: number): void {
    if (!(k > 0) || k === this.timeScale) return;
    this.timeScale = k;
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
      this.start();
    }
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  isOnline(): boolean {
    return !this.hasFault('offline');
  }

  latest(): ScaleReading | null {
    return this.lastReading;
  }

  onReading(listener: (reading: ScaleReading) => void): Unsubscribe {
    return this.readings.on(listener);
  }

  onOnlineChange(listener: (online: boolean) => void): Unsubscribe {
    return this.onlineChanges.on(listener);
  }

  /** Машина заехала (или догрузилась): полная нагрузка на платформу, кг, и развесовка по осям. */
  placeLoad(kg: number, axles: AxleLayout = UNIFORM_LOAD): void {
    if (!Number.isFinite(kg) || kg < 0) throw new AdapterError(`scale:${this.id}`, `Invalid load ${kg} kg`, false);
    this.loadKg = kg;
    if (kg >= OCCUPIED_KG) this.axles = axles;
    this.retarget();
  }

  /** Машина съехала. */
  removeLoad(): void {
    this.placeLoad(0);
  }

  /** Истинная нагрузка, к которой идут показания (для симулятора и тестов). */
  targetKg(): number {
    return this.step.toKg;
  }

  /** Внести неисправность; неисправность того же вида (и того же луча) заменяется. */
  injectFault(fault: ScaleFault): void {
    this.changeFaults([...this.faults.filter((f) => !sameFault(f.fault, fault)), { fault, since: this.realNow() }]);
  }

  /** Убрать неисправности одного вида (машина доехала, связь восстановилась). */
  clearFault(kind: ScaleFault['kind']): void {
    this.changeFaults(this.faults.filter((f) => f.fault.kind !== kind));
  }

  clearFaults(): void {
    this.changeFaults([]);
  }

  private changeFaults(next: ActiveFault[]): void {
    const wasOnline = this.isOnline();
    const offShare = this.offPlatformShare();
    this.faults = next;
    // Колесо съехало на землю или вернулось на платформу — нагрузка меняется плавно, как при заезде.
    if (this.offPlatformShare() !== offShare) this.retarget();
    this.notifyOnline(wasOnline);
  }

  /** Новая цель показаний — с текущего положения платформы: изменение посреди колебаний остаётся плавным. */
  private retarget(): void {
    const now = this.realNow();
    const toKg = this.loadKg >= OCCUPIED_KG ? this.loadKg * (1 - this.offPlatformShare()) : this.loadKg;
    this.step = { fromKg: loadSignalKg(this.step, now), toKg, startedAt: now };
  }

  /** Колесо на краю: какая ось и какая доля полной массы стоит на земле. */
  private axleOff(): { beam: PlatformBeam; index: number; groundShare: number } | null {
    const fault = this.faults.find((f) => f.fault.kind === 'axle_off')?.fault;
    if (fault?.kind !== 'axle_off' || this.axles.length === 0) return null;
    const offsets = this.axles.map((a) => a.offsetM);
    const index = offsets.indexOf(fault.beam === 'entry' ? Math.max(...offsets) : Math.min(...offsets));
    const total = this.axles.reduce((sum, a) => sum + a.share, 0);
    return { beam: fault.beam, index, groundShare: (this.axles[index]!.share / total) * AXLE_OFF_GROUND_SHARE };
  }

  private offPlatformShare(): number {
    return this.axleOff()?.groundShare ?? 0;
  }

  private sample(): void {
    if (!this.isOnline()) return;
    const now = this.realNow();
    const loadKg = loadSignalKg(this.step, now) + sensorNoiseKg(this.step, now, this.rng);
    const biasKg = this.faultBiasKg(now);
    const shown = this.display.push(loadKg + biasKg);
    this.lastReading = {
      scaleId: this.id,
      kg: shown.kg,
      terminalStable: shown.stable,
      at: this.clock.now(),
      platform: this.platformSensors(now, loadKg, biasKg),
    };
    this.readings.emit(this.lastReading);
  }

  /** Датчики платформы в момент now: раскладка нагрузки по осям (с учётом движения машины) и лучи. */
  private platformSensors(now: number, loadKg: number, biasKg: number): PlatformSensors {
    const t = now - this.step.startedAt;
    const drivingOn = this.step.fromKg < OCCUPIED_KG && this.step.toKg >= OCCUPIED_KG;
    const drivingOff = this.step.fromKg >= OCCUPIED_KG && this.step.toKg < OCCUPIED_KG;
    const progress = Math.min(1, Math.max(0, t / LOAD_DYNAMICS.rampMs));
    const driveShiftM = drivingOn ? -(1 - progress) * DRIVE_SHIFT_M : drivingOff ? progress * DRIVE_SHIFT_M : 0;
    const { axles, shiftM } = this.placement(driveShiftM);
    const cellsKg = cellShares(axles, shiftM).map((share) =>
      Math.round(share * loadKg + biasKg / CELL_COUNT + uniform(this.cellRng, -CELL_NOISE_KG, CELL_NOISE_KG)),
    );
    return {
      cellsKg,
      entryBeamBlocked: (drivingOn && t < PLATFORM_BEAM_MS) || this.beamFault('entry'),
      exitBeamBlocked: (drivingOff && t < PLATFORM_BEAM_MS) || this.beamFault('exit'),
    };
  }

  /**
   * Как машина стоит на платформе: обычно — по ходу заезда/съезда; с колесом на краю — крайняя ось
   * у самого края платформы, и на платформу давит только часть её нагрузки.
   */
  private placement(driveShiftM: number): { axles: AxleLayout; shiftM: number } {
    const off = this.axleOff();
    if (off === null) return { axles: this.axles, shiftM: driveShiftM };
    const spanM = Math.max(0, ...this.axles.map((a) => a.offsetM));
    const edgeShiftM = PLATFORM_LENGTH_M / 2 - spanM / 2;
    const axles = this.axles.map((a, i) =>
      i === off.index ? { ...a, share: a.share * (1 - AXLE_OFF_GROUND_SHARE) } : a,
    );
    return { axles, shiftM: off.beam === 'entry' ? -edgeShiftM : edgeShiftM };
  }

  private beamFault(beam: PlatformBeam): boolean {
    return this.faults.some(
      (f) => (f.fault.kind === 'beam_blocked' || f.fault.kind === 'axle_off') && f.fault.beam === beam,
    );
  }

  private faultBiasKg(now: number): number {
    let bias = 0;
    for (const { fault, since } of this.faults) {
      if (fault.kind === 'drift') bias += (fault.kgPerSec * (now - since)) / 1_000;
      else if (fault.kind === 'offset') bias += fault.kg;
    }
    return bias;
  }

  private hasFault(kind: ScaleFault['kind']): boolean {
    return this.faults.some((f) => f.fault.kind === kind);
  }

  private notifyOnline(wasOnline: boolean): void {
    const online = this.isOnline();
    if (online !== wasOnline) this.onlineChanges.emit(online);
  }
}

function sameFault(a: ScaleFault, b: ScaleFault): boolean {
  if (a.kind === 'beam_blocked' && b.kind === 'beam_blocked') return a.beam === b.beam;
  return a.kind === b.kind;
}

