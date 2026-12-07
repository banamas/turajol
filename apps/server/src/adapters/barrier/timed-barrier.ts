/**
 * Шлагбаум как конечный автомат с реальным временем хода стрелы:
 *
 *   closed ──open()──▶ opening ──1,2 с──▶ open ──passage()/20 с/close()──▶ closing ──1,2 с──▶ closed
 *                         ▲                                                    │
 *                         └──────── open() или перекрытый ИК-луч во время закрытия ──┘ (реверс — безопасность)
 *
 * Сам автомат одинаков для симулятора и настоящих контроллеров; различается только
 * «привод» (BarrierActuator) — кто физически подаёт команду: никто, HTTP-реле или катушка Modbus.
 * Положение стрелы у простых реле не читается, поэтому состояние ведём по времени хода.
 *
 * Датчики полосы (LaneDetectors, если есть):
 *  - ИК-луч под стрелой перекрыт — стрелу не опускаем (команда закрытия ждёт, пока луч свободен),
 *    а если луч перекрыли во время закрытия — стрела разворачивается вверх;
 *  - машина проехала, когда петля и луч освободились после того, как были заняты при поднятой
 *    стреле, — закрываем сами (причина passage), не дожидаясь 20 с.
 * Каждая команда open() пропускает одну машину: если пропустили две подряд, стрела ждёт, пока
 * проедут обе (иначе вторая въехала бы под опускающуюся стрелу).
 *
 * Светофор зелёный, пока стрела открыта и хотя бы одна пропущенная машина ещё не уехала со
 * стоп-линии (съехала с петли вперёд, под стрелу). Уехала, а стрела стоит (ждёт освобождения
 * луча) — красный: следующему водителю ехать нельзя. Под стрелой препятствие (луч перекрыт, а петля
 * свободна; держится, пока луч не освободится) — тоже красный, даже если машину пропустили.
 * Без датчиков петля и луч считаются свободными, светофор следует за стрелой.
 */
import type { BarrierState } from '@tz/shared';
import type { Clock } from '../../core/clock';
import { AdapterError, describeError } from '../errors';
import type {
  AdapterLogger,
  Barrier,
  BarrierChangeCause,
  BarrierKind,
  BarrierStateChange,
  LaneDetectorState,
  LaneDetectors,
  LaneSensors,
  Unsubscribe,
} from '../types';
import { Emitter } from '../util/emitter';
import { SerialQueue } from '../util/serial-queue';
import { sameLaneSensors, trafficLightFor } from './lane-sensors';

export interface BarrierActuator {
  /** Подать команду; AdapterError — контроллер недоступен. */
  open(): Promise<void>;
  close(): Promise<void>;
}

export interface BarrierTimings {
  /** Время хода стрелы в одну сторону, мс. */
  travelMs: number;
  /** Если никто не проехал — закрыть через столько мс после открытия. */
  autoCloseMs: number;
}

export const DEFAULT_BARRIER_TIMINGS: BarrierTimings = { travelMs: 1_200, autoCloseMs: 20_000 };

export interface TimedBarrierOptions {
  id: string;
  kind: BarrierKind;
  actuator: BarrierActuator;
  clock: Clock;
  log: AdapterLogger;
  timings?: Partial<BarrierTimings>;
  /** Петля и ИК-луч полосы; нет — показания выводятся из положения стрелы. */
  detectors?: LaneDetectors | null;
}

type CloseCause = Extract<BarrierChangeCause, 'command' | 'passage' | 'auto_close'>;

interface Waiter {
  target: BarrierState;
  resolve: () => void;
  reject: (err: Error) => void;
}

export class TimedBarrier implements Barrier {
  readonly id: string;
  readonly kind: BarrierKind;
  private current: BarrierState = 'closed';
  private online = true;
  private travelTimer: NodeJS.Timeout | null = null;
  private autoCloseTimer: NodeJS.Timeout | null = null;
  /** Закрыть сразу, как только стрела откроется (машина проехала под открывающейся стрелой). */
  private pendingClose: CloseCause | null = null;
  /** Закрыть, как только освободится ИК-луч (под стрелой машина). */
  private closeWhenClear: CloseCause | null = null;
  /** Почему стрела сейчас опускается — чтобы после разворота по ИК-лучу закрыть по той же причине. */
  private closingCause: CloseCause | null = null;
  /** Сколько машин пропущено командой open() с последнего закрытия и ещё не проехало. */
  private authorizedPasses = 0;
  /** Луч перекрывали с прошлого проезда — значит, машина была под стрелой. */
  private beamSeen = false;
  /** Сколько пропущенных машин ещё стоят у стоп-линии (не съехали с петли вперёд) — им горит зелёный. */
  private driversToGo = 0;
  /** Луч перекрыт не машиной у стоп-линии (петля была свободна) — под стрелой препятствие или хвост проехавшей. */
  private obstacleUnderBoom = false;
  private waiters: Waiter[] = [];
  private readonly commands = new SerialQueue();
  private readonly changes: Emitter<BarrierStateChange>;
  private readonly sensorChanges: Emitter<LaneSensors>;
  private readonly timings: BarrierTimings;
  private readonly actuator: BarrierActuator;
  private readonly detectors: LaneDetectors | null;
  /** Последнее состояние входов датчиков (null — нет связи с модулем входов или датчиков нет). */
  private inputs: LaneDetectorState | null;
  /** Последние разосланные показания — чтобы слать событие только при изменении. */
  private lastSensors: LaneSensors;
  private readonly offDetectors: Unsubscribe | null;
  protected readonly clock: Clock;
  protected readonly log: AdapterLogger;

  constructor(options: TimedBarrierOptions) {
    this.id = options.id;
    this.kind = options.kind;
    this.actuator = options.actuator;
    this.clock = options.clock;
    this.log = options.log;
    this.timings = { ...DEFAULT_BARRIER_TIMINGS, ...options.timings };
    this.changes = new Emitter(options.log, `barrier.${options.id}.state`);
    this.sensorChanges = new Emitter(options.log, `barrier.${options.id}.sensors`);
    this.detectors = options.detectors ?? null;
    this.inputs = this.detectors?.read() ?? null;
    this.lastSensors = this.computeSensors();
    this.offDetectors = this.detectors?.onChange((state) => this.onDetectors(state)) ?? null;
  }

  state(): BarrierState {
    return this.current;
  }

  isOnline(): boolean {
    return this.online;
  }

  sensors(): LaneSensors {
    return this.computeSensors();
  }

  onStateChange(listener: (change: BarrierStateChange) => void): Unsubscribe {
    return this.changes.on(listener);
  }

  onSensorsChange(listener: (sensors: LaneSensors) => void): Unsubscribe {
    return this.sensorChanges.on(listener);
  }

  async open(): Promise<void> {
    this.closeWhenClear = null;
    this.authorizedPasses += 1;
    this.driversToGo += 1;
    if (this.current === 'open') {
      this.armAutoClose(); // повторная команда продлевает время ожидания проезда
      this.notifySensors(); // светофор снова зелёный для пропущенной машины
      return;
    }
    if (this.current !== 'opening') {
      await this.actuate('open');
      // Пока ждали контроллер, стрелу мог открыть параллельный вызов.
      if (this.current === 'closed' || this.current === 'closing') this.startTravel('opening', 'command');
    }
    return this.waitFor('open');
  }

  async close(): Promise<void> {
    if (this.current === 'closed') return;
    if (this.current === 'opening') this.pendingClose = 'command';
    else if (this.current === 'open') await this.beginClosing('command');
    return this.waitFor('closed');
  }

  passage(): void {
    this.closeAfterPassage();
  }

  stop(): void {
    this.clearTravel();
    this.clearAutoClose();
    this.offDetectors?.();
    this.detectors?.stop();
    const waiters = this.waiters;
    this.waiters = [];
    for (const waiter of waiters) waiter.reject(new AdapterError(`barrier:${this.id}`, 'Barrier stopped', false));
  }

  // ───────────────────────────── Датчики полосы ─────────────────────────────

  private onDetectors(next: LaneDetectorState | null): void {
    const prev = this.inputs;
    this.inputs = next;
    if (next !== null) {
      if (!next.irBeamBlocked) this.obstacleUnderBoom = false;
      else if (!next.loopOccupied) this.obstacleUnderBoom = true;
    }
    if (prev !== null && next !== null && this.leftStopLine(prev, next)) {
      this.driversToGo = Math.max(0, this.driversToGo - 1);
    }
    // Не через passage(): наследник (симулятор) переопределяет его как «машина поехала».
    if (prev !== null && next !== null && this.vehiclePassed(prev, next)) this.closeAfterPassage();
    if (next?.irBeamBlocked && this.current === 'closing') this.reverseForSafety();
    if (next !== null && !next.irBeamBlocked) this.releaseDeferredClose();
    this.notifySensors();
  }

  /**
   * Машина проехала: при поднятой стреле петля и луч освободились, а машина была под лучом.
   * Мигание луча в просвете между тягачом и прицепом проездом не считается — петля под прицепом
   * ещё занята; уход с петли без луча (машину отогнали к будке) — тоже. Луча нет — проезд по петле.
   */
  private vehiclePassed(prev: LaneDetectorState, next: LaneDetectorState): boolean {
    if (next.irBeamBlocked) this.beamSeen = true;
    const boomUp = this.current === 'open' || this.current === 'opening';
    const wasBusy = prev.loopOccupied || prev.irBeamBlocked;
    const nowClear = !next.loopOccupied && !next.irBeamBlocked;
    if (!boomUp || !wasBusy || !nowClear) return false;
    const underBoom = this.beamSeen || !(this.detectors?.hasIrBeam ?? false);
    this.beamSeen = false;
    return underBoom;
  }

  /**
   * Пропущенная машина уехала со стоп-линии: при поднятой стреле съехала с петли вперёд — под стрелу
   * (луч перекрыт сейчас, был перекрыт только что или с прошлого проезда; луча нет — по петле).
   * Съехала с петли назад, к будке охраны, луч не трогая, — не уехала: стрела и зелёный ждут её.
   */
  private leftStopLine(prev: LaneDetectorState, next: LaneDetectorState): boolean {
    const boomUp = this.current === 'open' || this.current === 'opening';
    if (!boomUp || !prev.loopOccupied || next.loopOccupied) return false;
    const underBoom = next.irBeamBlocked || prev.irBeamBlocked || this.beamSeen;
    return underBoom || !(this.detectors?.hasIrBeam ?? false);
  }

  /** Машина проехала — закрыть (если стрела ещё поднимается — сразу после открытия). */
  private closeAfterPassage(): void {
    this.authorizedPasses = Math.max(0, this.authorizedPasses - 1);
    // Пропущенных у стоп-линии не осталось — ждать некого, даже если чей-то проезд датчики не
    // увидели (луч держало препятствие): иначе стрела стояла бы открытой ещё 20 с.
    if (this.authorizedPasses > 0 && this.driversToGo > 0) {
      // Пропущена ещё одна машина — стрела ждёт её (с прежним пределом 20 с на проезд).
      if (this.current === 'open') this.armAutoClose();
      return;
    }
    if (this.current === 'opening') this.pendingClose = 'passage';
    else if (this.current === 'open') this.closeInBackground('passage');
  }

  private beamBlocked(): boolean {
    return this.inputs?.irBeamBlocked ?? false;
  }

  /** Луч перекрыли во время закрытия: стрела идёт вверх, закроемся по той же причине, когда машина проедет. */
  private reverseForSafety(): void {
    this.pendingClose = this.closingCause ?? 'command';
    this.log.warn({ barrierId: this.id }, 'IR beam blocked while closing: boom reverses');
    this.startTravel('opening', 'safety');
    this.actuate('open').catch((err: unknown) =>
      this.log.error({ err, barrierId: this.id }, 'barrier failed to reverse on IR beam'),
    );
  }

  private releaseDeferredClose(): void {
    const cause = this.closeWhenClear;
    if (cause === null || this.current !== 'open') return;
    this.closeWhenClear = null;
    this.closeInBackground(cause);
  }

  private computeSensors(): LaneSensors {
    const inputs = this.inputs;
    const inputsLinked = this.detectors === null || inputs !== null;
    return {
      loopOccupied: inputs?.loopOccupied ?? false,
      irBeamBlocked: inputs?.irBeamBlocked ?? false,
      trafficLight: trafficLightFor(this.current, this.online, this.laneClearFor()),
      controllerOnline: this.online && inputsLinked,
    };
  }

  /** Пропущенной машине можно ехать: она ещё у стоп-линии, стрела не ждёт закрытия, под стрелой пусто. */
  private laneClearFor(): boolean {
    return this.driversToGo > 0 && this.closeWhenClear === null && !this.obstacleUnderBoom;
  }

  private notifySensors(): void {
    const next = this.computeSensors();
    if (sameLaneSensors(this.lastSensors, next)) return;
    this.lastSensors = next;
    this.sensorChanges.emit(next);
  }

  // ───────────────────────────── Автомат стрелы ─────────────────────────────

  private async actuate(command: 'open' | 'close'): Promise<void> {
    try {
      await this.commands.run(() => (command === 'open' ? this.actuator.open() : this.actuator.close()));
      this.setOnline(true);
    } catch (err) {
      this.setOnline(false);
      throw err instanceof AdapterError
        ? err
        : new AdapterError(`barrier:${this.id}`, `Barrier ${command} failed: ${describeError(err)}`, true, {
            cause: err,
          });
    }
  }

  private setOnline(online: boolean): void {
    if (this.online === online) return;
    this.online = online;
    this.notifySensors();
  }

  private async beginClosing(cause: CloseCause): Promise<void> {
    this.clearAutoClose();
    // Под стрелой машина: опускать нельзя, закроемся, когда луч освободится (светофор — красный).
    if (this.beamBlocked()) {
      this.deferClose(cause);
      return;
    }
    await this.actuate('close');
    if (this.current !== 'open') return;
    if (this.beamBlocked()) this.deferClose(cause);
    else {
      this.closingCause = cause;
      this.startTravel('closing', cause);
    }
  }

  private deferClose(cause: CloseCause): void {
    this.closeWhenClear = cause;
    this.notifySensors();
  }

  /** Закрытие без ожидающего вызывающего: при отказе контроллера пробуем снова позже. */
  private closeInBackground(cause: CloseCause): void {
    this.beginClosing(cause).catch((err: unknown) => {
      this.log.error({ err, barrierId: this.id, cause }, 'barrier failed to close, will retry');
      if (this.current === 'open') this.armAutoClose();
    });
  }

  private startTravel(state: 'opening' | 'closing', cause: BarrierChangeCause): void {
    this.clearTravel();
    this.transition(state, cause);
    this.travelTimer = setTimeout(() => {
      this.travelTimer = null;
      if (state === 'opening') this.handleOpened();
      else {
        this.closingCause = null;
        this.transition('closed', 'travel_done');
      }
    }, this.timings.travelMs);
  }

  private handleOpened(): void {
    this.transition('open', 'travel_done');
    const pending = this.pendingClose;
    this.pendingClose = null;
    if (pending) this.closeInBackground(pending);
    else this.armAutoClose();
  }

  private armAutoClose(): void {
    this.clearAutoClose();
    this.autoCloseTimer = setTimeout(() => {
      this.autoCloseTimer = null;
      if (this.current === 'open') this.closeInBackground('auto_close');
    }, this.timings.autoCloseMs);
  }

  private transition(state: BarrierState, cause: BarrierChangeCause): void {
    const prev = this.current;
    if (prev === state) return;
    this.current = state;
    if (state === 'closed') {
      this.authorizedPasses = 0;
      this.driversToGo = 0;
      this.beamSeen = false;
    }
    this.changes.emit({ barrierId: this.id, prev, state, cause, at: this.clock.now() });
    this.notifySensors();
    const reached = this.waiters.filter((w) => w.target === state);
    this.waiters = this.waiters.filter((w) => w.target !== state);
    for (const waiter of reached) waiter.resolve();
  }

  private waitFor(target: BarrierState): Promise<void> {
    if (this.current === target) return Promise.resolve();
    return new Promise((resolve, reject) => this.waiters.push({ target, resolve, reject }));
  }

  private clearTravel(): void {
    if (this.travelTimer) clearTimeout(this.travelTimer);
    this.travelTimer = null;
  }

  private clearAutoClose(): void {
    if (this.autoCloseTimer) clearTimeout(this.autoCloseTimer);
    this.autoCloseTimer = null;
  }
}
