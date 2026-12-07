/**
 * Мгновенное железо для прогрева дня и тестов: те же контракты адаптеров, но физика «проматывается»
 * синхронно. Камера распознаёт с теми же ошибками OCR сразу (и с тем же кадром из библиотеки фото),
 * шлагбаум открывается без хода стрелы, весы при заезде выдают 6 секунд показаний 10 Гц «реального»
 * времени-счётчика — сервис весовой видит обычную стабилизацию и фиксирует вес сам, как в живом демо.
 * Датчиков полосы и платформы прогрев не моделирует: их видно только вживую. Исключение — демо-
 * неисправности (тесты сценариев): колесо на краю отдаёт перекрытый луч платформы, препятствие —
 * перекрытый ИК-луч полосы, обрыв связи — молчащий терминал.
 */
import type { BarrierState, PlatformBeam } from '@tz/shared';
import { normalizePlate } from '@tz/shared';
import type {
  Barrier,
  BarrierStateChange,
  CaptureQuality,
  LaneSensors,
  Connectivity,
  ScaleReading,
  ScaleTerminal,
  SmsGateway,
  SmsSendResult,
  Unsubscribe,
} from '../adapters';
import { boomDerivedSensors, demoFrame, frameLighting, MockOneCClient, sameLaneSensors } from '../adapters';
import { BasePlateCamera } from '../adapters/camera/base-camera';
import { recognitionLatencyMs, simulateOcr } from '../adapters/camera/ocr-noise';
import { NoTrafficProvider } from '../adapters/traffic/no-traffic';
import type { Clock } from '../core/clock';
import { GATE_CAMERA_ID, GATE_ID, WEIGHBRIDGE_IDS } from '../db/seed/world';
import { DEFAULT_PARAMS } from '../domain/params';
import { roundTo } from '../domain/stats';
import type { ServiceAdapters } from '../services';
import type { Logger } from '../services/context';
import type { GateVehicle, PlatformScale, SimHardware } from './hardware';
import type { Rng } from './random';

const READING_PERIOD_MS = 100;
/** Заезд: столько «реального» времени показаний — хватает окна стабилизации 3 с и удержания 2 с. */
const SETTLE_PUMP_MS = 6_000;
/** Съезд: платформа пуста дольше секунды — сервис понимает, что машина уехала. */
const EXIT_PUMP_MS = 1_500;
/** Колесо на краю: стоит дольше порога тревоги весовой — тревога и подсказка водителю успевают сработать. */
const AXLE_OFF_PUMP_MS = DEFAULT_PARAMS.weight.beamAlertMs + 5_000;
/** Колесо на краю: какая доля массы на земле (как у симулятора терминала: половина задней тележки). */
const AXLE_OFF_GROUND_SHARE = 0.15;
const DIVISION_KG = 20;

/** «Реальное» время прогрева: двигается только показаниями весов. */
class ManualRealTime {
  constructor(private t = 1_000_000) {}

  readonly now = (): number => this.t;

  advance(ms: number): void {
    this.t += ms;
  }
}

class Listeners<T> {
  private readonly set = new Set<(value: T) => void>();

  add(listener: (value: T) => void): Unsubscribe {
    this.set.add(listener);
    return () => this.set.delete(listener);
  }

  emit(value: T): void {
    for (const l of this.set) l(value);
  }

  clear(): void {
    this.set.clear();
  }
}

/** Камера КПП: распознавание с шумом OCR сразу, синхронно. */
class InstantPlateCamera extends BasePlateCamera {
  readonly kind = 'sim';

  constructor(
    clock: Clock,
    log: Logger,
    private readonly rng: Rng,
    private readonly utcOffsetMin: number,
  ) {
    super({ id: GATE_CAMERA_ID, gateId: GATE_ID, clock, log });
  }

  present(vehicle: GateVehicle, quality: CaptureQuality): void {
    const next = () => this.rng.next();
    const plate = normalizePlate(vehicle.plate);
    const frame = this.frameOf({ ...vehicle, plate });
    const lighting = frameLighting(frame);
    const ocr = simulateOcr(plate, quality, next, lighting);
    this.publish(ocr.raw, ocr.confidence, recognitionLatencyMs(quality, next, lighting), frame);
  }

  /** Готовое «плохое» распознавание той же машины — кадр всё равно её. */
  presentRead(raw: string, confidence: number, vehicle: GateVehicle): void {
    this.ingest({ plate: raw, confidence, frame: this.frameOf({ ...vehicle, plate: normalizePlate(vehicle.plate) }) });
  }

  private frameOf(vehicle: GateVehicle) {
    return demoFrame(vehicle, this.clock.now(), this.utcOffsetMin);
  }

  isOnline(): boolean {
    return true;
  }

  stop(): void {
    // Таймеров нет — останавливать нечего.
  }
}

/** Шлагбаум без хода стрелы. Препятствие под стрелой не даёт её опустить, пока его не уберут. */
class InstantBarrier implements Barrier {
  readonly id = GATE_ID;
  readonly kind = 'sim';
  private current: BarrierState = 'closed';
  private obstacle = false;
  /** Закрыть, как только уберут препятствие (машина проехала или команда закрытия). */
  private closeWhenClear = false;
  private readonly changes = new Listeners<BarrierStateChange>();
  private readonly sensorChanges = new Listeners<LaneSensors>();

  constructor(private readonly clock: Clock) {}

  state(): BarrierState {
    return this.current;
  }

  isOnline(): boolean {
    return true;
  }

  open(): Promise<void> {
    this.set('open', 'command');
    return Promise.resolve();
  }

  close(): Promise<void> {
    if (this.obstacle) this.deferClose();
    else this.set('closed', 'command');
    return Promise.resolve();
  }

  passage(): void {
    if (this.obstacle) this.deferClose();
    else this.set('closed', 'passage');
  }

  setObstacle(blocked: boolean): void {
    if (this.obstacle === blocked) return;
    this.obstacle = blocked;
    this.sensorChanges.emit(this.sensors());
    if (blocked || !this.closeWhenClear) return;
    this.closeWhenClear = false;
    this.set('closed', 'passage');
  }

  onStateChange(listener: (change: BarrierStateChange) => void): Unsubscribe {
    return this.changes.add(listener);
  }

  /** Под стрелой препятствие или стрела ждёт, чтобы опуститься, — водителю красный (как у TimedBarrier). */
  sensors(): LaneSensors {
    const vehicleMayGo = !this.closeWhenClear && !this.obstacle;
    return { ...boomDerivedSensors(this.current, true, vehicleMayGo), irBeamBlocked: this.obstacle };
  }

  onSensorsChange(listener: (sensors: LaneSensors) => void): Unsubscribe {
    return this.sensorChanges.add(listener);
  }

  stop(): void {
    this.changes.clear();
    this.sensorChanges.clear();
  }

  private deferClose(): void {
    if (this.closeWhenClear) return;
    const before = this.sensors();
    this.closeWhenClear = true;
    const after = this.sensors();
    if (!sameLaneSensors(before, after)) this.sensorChanges.emit(after);
  }

  private set(state: BarrierState, cause: BarrierStateChange['cause']): void {
    const prev = this.current;
    if (prev === state) return;
    const before = this.sensors();
    this.current = state;
    this.changes.emit({ barrierId: this.id, prev, state, cause, at: this.clock.now() });
    const after = this.sensors();
    if (!sameLaneSensors(before, after)) this.sensorChanges.emit(after);
  }
}

/** Весы: заезд и съезд «проматывают» показания терминала синхронно. */
class SyntheticScale implements ScaleTerminal, PlatformScale {
  readonly kind = 'sim';
  private targetKg = 0;
  /** Колесо на краю (демо-неисправность): у какого луча; null — машина стоит целиком. */
  private axleOff: PlatformBeam | null = null;
  private linked = true;
  private last: ScaleReading | null = null;
  private readonly readings = new Listeners<ScaleReading>();
  private readonly online = new Listeners<boolean>();

  constructor(
    readonly id: string,
    private readonly clock: Clock,
    private readonly real: ManualRealTime,
  ) {}

  placeLoad(kg: number): void {
    // Развесовка по осям прогреву не нужна: датчиков платформы мгновенные весы не отдают.
    this.targetKg = roundTo(kg, DIVISION_KG);
    this.pump(this.axleOff === null ? SETTLE_PUMP_MS : AXLE_OFF_PUMP_MS);
  }

  removeLoad(): void {
    this.targetKg = 0;
    this.pump(EXIT_PUMP_MS);
  }

  setAxleOff(beam: PlatformBeam | null): void {
    if (this.axleOff === beam) return;
    this.axleOff = beam;
    if (this.targetKg > 0) this.pump(beam === null ? SETTLE_PUMP_MS : AXLE_OFF_PUMP_MS);
  }

  setLinkLost(lost: boolean): void {
    if (this.linked === !lost) return;
    this.linked = !lost;
    this.online.emit(this.linked);
    // Связь вернулась — терминал снова отдаёт вес машины, которая ждала на платформе.
    if (this.linked && this.targetKg > 0) this.pump(SETTLE_PUMP_MS);
  }

  isOnline(): boolean {
    return this.linked;
  }

  latest(): ScaleReading | null {
    return this.last;
  }

  onReading(listener: (reading: ScaleReading) => void): Unsubscribe {
    return this.readings.add(listener);
  }

  onOnlineChange(listener: (online: boolean) => void): Unsubscribe {
    return this.online.add(listener);
  }

  start(): void {
    // Показания идут только при заезде и съезде.
  }

  stop(): void {
    this.readings.clear();
    this.online.clear();
  }

  private pump(durationMs: number): void {
    if (!this.linked) return;
    for (let t = 0; t < durationMs; t += READING_PERIOD_MS) {
      this.real.advance(READING_PERIOD_MS);
      const reading = this.reading();
      this.last = reading;
      this.readings.emit(reading);
    }
  }

  /** Показание: колесо на краю — вес занижен и луч перекрыт; иначе датчиков платформы нет. */
  private reading(): ScaleReading {
    const base = { scaleId: this.id, terminalStable: true, at: this.clock.now() };
    if (this.axleOff === null || this.targetKg === 0) return { ...base, kg: this.targetKg, platform: null };
    const kg = roundTo(this.targetKg * (1 - AXLE_OFF_GROUND_SHARE), DIVISION_KG);
    return {
      ...base,
      kg,
      platform: {
        cellsKg: Array.from({ length: 6 }, () => Math.round(kg / 6)),
        entryBeamBlocked: this.axleOff === 'entry',
        exitBeamBlocked: this.axleOff === 'exit',
      },
    };
  }
}

/** Интернет на прогреве «есть», переключателя нет. */
class AlwaysOnline implements Connectivity {
  isOnline(): boolean {
    return true;
  }

  setOnline(): void {
    // На прогреве сеть не переключают.
  }

  onChange(): Unsubscribe {
    return () => undefined;
  }
}

/** SMS прогрева пишутся в журнал сервисом, а «уходят» в никуда — водители симулированы. */
class SinkSmsGateway implements SmsGateway {
  readonly kind = 'sim';

  channel(): 'provider' {
    return 'provider';
  }

  send(): Promise<SmsSendResult> {
    return Promise.resolve({ channel: 'provider', providerId: null, parts: 1 });
  }

  stop(): void {
    // Ресурсов нет.
  }
}

export interface FastHardware {
  /** Адаптеры для отдельного экземпляра сервисов (createServices). */
  readonly adapters: ServiceAdapters;
  readonly hardware: SimHardware;
  readonly realNow: () => number;
}

export function createFastHardware(options: {
  clock: Clock;
  log: Logger;
  rng: Rng;
  /** Пробки мира симуляции (в живом демо — профиль SimTrafficProvider). */
  trafficFactor: (routeId: string, at: number) => number;
  /** Пояс завода: ночной режим кадров камеры. */
  utcOffsetMin: number;
}): FastHardware {
  const real = new ManualRealTime();
  const camera = new InstantPlateCamera(options.clock, options.log, options.rng, options.utcOffsetMin);
  const barrier = new InstantBarrier(options.clock);
  const scales = new Map<string, SyntheticScale>(
    WEIGHBRIDGE_IDS.map((id) => [id, new SyntheticScale(id, options.clock, real)]),
  );

  const hardware: SimHardware = {
    gateId: GATE_ID,
    presentToCamera: (vehicle, quality) => camera.present(vehicle, quality),
    ingestRead: (raw, confidence, vehicle) => camera.presentRead(raw, confidence, vehicle),
    vehicleAtBarrier: () => undefined,
    vehicleLeftBarrier: () => undefined,
    passage: () => barrier.passage(),
    barrierState: () => barrier.state(),
    setGateObstacle: (blocked) => barrier.setObstacle(blocked),
    platform: (scaleId) => scales.get(scaleId) ?? null,
    trafficFactor: options.trafficFactor,
    reset() {
      barrier.setObstacle(false);
      for (const scale of scales.values()) {
        scale.setAxleOff(null);
        scale.setLinkLost(false);
        scale.removeLoad();
      }
    },
  };

  return {
    adapters: {
      connectivity: new AlwaysOnline(),
      cameras: new Map([[camera.id, camera]]),
      barriers: new Map([[barrier.id, barrier]]),
      scales: new Map<string, ScaleTerminal>(scales),
      sms: new SinkSmsGateway(),
      traffic: new NoTrafficProvider(),
      onec: new MockOneCClient(),
    },
    hardware,
    realNow: real.now,
  };
}
