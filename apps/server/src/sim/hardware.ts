/**
 * Железо, которым симулятор «двигает» мир: камера КПП (машина в кадре), полоса КПП (машина
 * встала у шлагбаума, отъехала, проехала), платформы весов (заехала/съехала) и настоящие пробки
 * мира. Сервисы узнают о машинах только через эти адаптеры — ровно как от настоящего оборудования.
 * Демо-неисправности для жюри (sim/faults.ts) — тоже через железо: колесо на краю платформы,
 * обрыв связи с весовым терминалом, препятствие под стрелой.
 *
 * Живое демо — симуляторы адаптеров (adapters.sim); прогрев дня и тесты — мгновенное железо
 * (fast-hardware.ts) с тем же контрактом.
 */
import type { BarrierState, PlatformBeam, VehicleType } from '@tz/shared';
import type { AxleLayout, CaptureQuality, SimAdapters, SimScaleTerminal } from '../adapters';
import { GATE_ID } from '../db/seed/world';

/** Платформа весов глазами машины: поставить нагрузку (с развесовкой по осям), убрать нагрузку. */
export interface PlatformScale {
  placeLoad(kg: number, axles: AxleLayout): void;
  removeLoad(): void;
  /** Колесо крайней оси на краю у луча beam (луч перекрыт, вес занижен); null — машина встала целиком. */
  setAxleOff(beam: PlatformBeam | null): void;
  /** Обрыв связи терминала с сервером (true) и восстановление (false). */
  setLinkLost(lost: boolean): void;
}

/** Машина перед камерой КПП: кадр снимает её саму, а не то, что прочитало распознавание. */
export interface GateVehicle {
  readonly plate: string;
  readonly vehicleType: VehicleType;
}

export interface SimHardware {
  readonly gateId: string;
  /** Машина встала у шлагбаума и попала в кадр; распознавание придёт событием plate_read. */
  presentToCamera(vehicle: GateVehicle, quality: CaptureQuality): void;
  /** Готовое распознавание с заданной уверенностью (сценарий «грязный номер»). */
  ingestRead(raw: string, confidence: number, vehicle: GateVehicle): void;
  /** Машина вернулась к шлагбауму (охрана пропустила её после проверки у будки). */
  vehicleAtBarrier(): void;
  /** Машина отъехала от шлагбаума, не проехав (ждёт охранника у будки). */
  vehicleLeftBarrier(): void;
  /** Машина проезжает под шлагбаумом. */
  passage(): void;
  /** Положение стрелы шлагбаума КПП. */
  barrierState(): BarrierState;
  /** Препятствие под стрелой (ИК-луч перекрыт, петля свободна) — true; убрали — false. */
  setGateObstacle(blocked: boolean): void;
  /** Симулируемая платформа; null — на весах настоящий терминал, вес фиксирует оператор. */
  platform(scaleId: string): PlatformScale | null;
  /** Множитель времени в пути на маршруте — «настоящие» пробки мира. */
  trafficFactor(routeId: string, at: number): number;
  /** Новый день: платформы и полоса КПП пусты, неисправностей нет, пробки — только суточный профиль. */
  reset(): void;
}

/** Платформа симулятора весов: неисправности демо — неисправности терминала. */
function simPlatform(scale: SimScaleTerminal): PlatformScale {
  return {
    placeLoad: (kg, axles) => scale.placeLoad(kg, axles),
    removeLoad: () => scale.removeLoad(),
    setAxleOff: (beam) => (beam === null ? scale.clearFault('axle_off') : scale.injectFault({ kind: 'axle_off', beam })),
    setLinkLost: (lost) => (lost ? scale.injectFault({ kind: 'offline' }) : scale.clearFault('offline')),
  };
}

export function liveHardware(sim: SimAdapters): SimHardware {
  const platforms = new Map([...sim.scales].map(([id, scale]) => [id, simPlatform(scale)]));
  return {
    gateId: GATE_ID,
    presentToCamera(vehicle, quality) {
      sim.barrier.vehicleArrived();
      // Обещание не отклоняется; результат обработает сервис КПП и пришлёт plate_read.
      void sim.camera.simulateVehicle({ ...vehicle, quality });
    },
    ingestRead(raw, confidence, vehicle) {
      sim.barrier.vehicleArrived();
      sim.camera.ingestVehicle(vehicle, raw, confidence);
    },
    vehicleAtBarrier() {
      sim.barrier.vehicleArrived();
    },
    vehicleLeftBarrier() {
      sim.barrier.vehicleLeft();
    },
    passage() {
      sim.barrier.passage();
    },
    barrierState() {
      return sim.barrier.state();
    },
    setGateObstacle(blocked) {
      sim.barrier.setObstacle(blocked);
    },
    platform(scaleId) {
      return platforms.get(scaleId) ?? null;
    },
    trafficFactor(routeId, at) {
      return sim.traffic.factorAt(routeId, at);
    },
    reset() {
      for (const scale of sim.scales.values()) {
        scale.clearFaults();
        scale.removeLoad();
      }
      sim.barrier.resetLane();
      sim.traffic.clearIncidents();
    },
  };
}
