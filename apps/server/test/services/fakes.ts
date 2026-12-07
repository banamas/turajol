/**
 * Детерминированное «железо» для интеграционных тестов сервисов: шлагбаум без хода стрелы,
 * весы, в которые тест сам «кладёт» показания, интернет-переключатель и реальное время-счётчик.
 */
import type { BarrierState } from '@tz/shared';
import type {
  Barrier,
  BarrierStateChange,
  Connectivity,
  LaneSensors,
  PlatformSensors,
  ScaleReading,
  ScaleTerminal,
  Unsubscribe,
} from '../../src/adapters';
import { boomDerivedSensors, sameLaneSensors } from '../../src/adapters';
import type { Clock } from '../../src/core/clock';

export class FakeConnectivity implements Connectivity {
  private online = true;
  private readonly listeners = new Set<(online: boolean) => void>();

  isOnline(): boolean {
    return this.online;
  }

  setOnline(online: boolean): void {
    if (online === this.online) return;
    this.online = online;
    for (const l of this.listeners) l(online);
  }

  onChange(listener: (online: boolean) => void): Unsubscribe {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }
}

/** Шлагбаум, который открывается и закрывается мгновенно; петлю и ИК-луч тест ставит сам. */
export class FakeBarrier implements Barrier {
  readonly kind = 'sim';
  private current: BarrierState = 'closed';
  private lane = { loopOccupied: false, irBeamBlocked: false };
  private readonly listeners = new Set<(change: BarrierStateChange) => void>();
  private readonly sensorListeners = new Set<(sensors: LaneSensors) => void>();
  readonly commands: ('open' | 'close')[] = [];

  constructor(
    readonly id: string,
    private readonly clock: Clock,
  ) {}

  state(): BarrierState {
    return this.current;
  }

  isOnline(): boolean {
    return true;
  }

  open(): Promise<void> {
    this.commands.push('open');
    this.set('open', 'command');
    return Promise.resolve();
  }

  close(): Promise<void> {
    this.commands.push('close');
    this.set('closed', 'command');
    return Promise.resolve();
  }

  passage(): void {
    this.set('closed', 'passage');
  }

  onStateChange(listener: (change: BarrierStateChange) => void): Unsubscribe {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  sensors(): LaneSensors {
    return { ...boomDerivedSensors(this.current, true), ...this.lane };
  }

  onSensorsChange(listener: (sensors: LaneSensors) => void): Unsubscribe {
    this.sensorListeners.add(listener);
    return () => this.sensorListeners.delete(listener);
  }

  /** Петля и луч полосы (как их прислал бы контроллер). */
  setLane(lane: { loopOccupied: boolean; irBeamBlocked: boolean }): void {
    this.withSensors(() => (this.lane = { ...lane }));
  }

  stop(): void {
    this.listeners.clear();
    this.sensorListeners.clear();
  }

  private set(state: BarrierState, cause: BarrierStateChange['cause']): void {
    const prev = this.current;
    if (prev === state) return;
    this.withSensors(() => {
      this.current = state;
      for (const l of this.listeners) l({ barrierId: this.id, prev, state, cause, at: this.clock.now() });
    });
  }

  private withSensors(mutate: () => void): void {
    const before = this.sensors();
    mutate();
    const after = this.sensors();
    if (!sameLaneSensors(before, after)) for (const l of this.sensorListeners) l(after);
  }
}

/** «Реальное» время теста: двигается только вручную (окно стабилизации весов, сроки кода). */
export class ManualRealTime {
  constructor(private t = 1_000_000) {}

  readonly now = (): number => this.t;

  advance(ms: number): void {
    this.t += ms;
  }
}

/** Весовой терминал: тест подаёт показания, каждое — через 100 мс «реального» времени (10 Гц). */
export class FakeScale implements ScaleTerminal {
  readonly kind = 'sim';
  private last: ScaleReading | null = null;
  private linked = true;
  private readonly readings = new Set<(r: ScaleReading) => void>();
  private readonly online = new Set<(online: boolean) => void>();

  constructor(
    readonly id: string,
    private readonly clock: Clock,
    private readonly real: ManualRealTime,
  ) {}

  /** Держать вес seconds секунд (10 показаний в секунду); platform — датчики платформы, если терминал их отдаёт. */
  hold(kg: number, seconds: number, platform: PlatformSensors | null = null): void {
    for (let i = 0; i < seconds * 10; i++) {
      this.real.advance(100);
      this.emit(kg, platform);
    }
  }

  emit(kg: number, platform: PlatformSensors | null = null): void {
    // Без связи терминал молчит: сервис видит последнее показание до обрыва.
    if (!this.linked) return;
    const reading: ScaleReading = { scaleId: this.id, kg, terminalStable: true, at: this.clock.now(), platform };
    this.last = reading;
    for (const l of this.readings) l(reading);
  }

  isOnline(): boolean {
    return this.linked;
  }

  /** Связь терминала с сервером пропала (false) или вернулась (true). */
  setOnline(online: boolean): void {
    if (this.linked === online) return;
    this.linked = online;
    for (const l of this.online) l(online);
  }

  latest(): ScaleReading | null {
    return this.last;
  }

  onReading(listener: (reading: ScaleReading) => void): Unsubscribe {
    this.readings.add(listener);
    return () => this.readings.delete(listener);
  }

  onOnlineChange(listener: (online: boolean) => void): Unsubscribe {
    this.online.add(listener);
    return () => this.online.delete(listener);
  }

  start(): void {}

  stop(): void {
    this.readings.clear();
  }
}
