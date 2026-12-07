/**
 * Виртуальный шлагбаум демо: тот же автомат и те же времена хода, что у настоящего, без привода,
 * и симулированная полоса — петля и ИК-луч (sim-lane.ts). Симулятор площадки сообщает, что машина
 * встала у шлагбаума, отъехала или проезжает; закрывает стрелу сам автомат — по датчикам, как на
 * настоящем КПП.
 */
import type { Clock } from '../../core/clock';
import type { AdapterLogger } from '../types';
import { SimLane, type SimLaneOptions } from './sim-lane';
import { TimedBarrier, type BarrierTimings } from './timed-barrier';

export interface SimBarrierOptions {
  id: string;
  clock: Clock;
  log: AdapterLogger;
  timings?: Partial<BarrierTimings>;
  /** Физическое время полосы (проезд под стрелой); по умолчанию — реальное. */
  lane?: SimLaneOptions;
}

export class SimBarrier extends TimedBarrier {
  private readonly lane: SimLane;
  /** Машина ждёт, пока стрела поднимется до конца (зелёный свет), и только потом едет. */
  private driveWhenOpen = false;

  constructor(options: SimBarrierOptions) {
    const lane = new SimLane(options.lane);
    super({
      id: options.id,
      clock: options.clock,
      log: options.log,
      timings: options.timings,
      kind: 'sim',
      actuator: { open: () => Promise.resolve(), close: () => Promise.resolve() },
      detectors: lane,
    });
    this.lane = lane;
    this.onStateChange((change) => {
      if (change.state !== 'open' || !this.driveWhenOpen) return;
      this.driveWhenOpen = false;
      this.lane.drivePast();
    });
  }

  /** Машина встала на петлю перед стрелой (по ней срабатывает камера). */
  vehicleArrived(): void {
    this.lane.vehicleArrived();
  }

  /** Машина отъехала с петли, не проехав (ждёт охранника у будки). */
  vehicleLeft(): void {
    this.driveWhenOpen = false;
    this.lane.vehicleLeft();
  }

  /**
   * Машина проезжает: если стрела ещё поднимается — водитель ждёт зелёного. Под стрелой машина
   * перекрывает ИК-луч ~2 с, затем полоса свободна и автомат закрывает стрелу (причина passage).
   */
  override passage(): void {
    if (this.state() === 'opening') this.driveWhenOpen = true;
    else this.lane.drivePast();
  }

  /**
   * Препятствие под стрелой (демо): ИК-луч перекрыт, пока его не уберут, — стрела не опускается,
   * а если опускалась — разворачивается вверх (защита автомата шлагбаума).
   */
  setObstacle(blocked: boolean): void {
    this.lane.setObstacle(blocked);
  }

  /** Новый демо-день: полоса пуста. */
  resetLane(): void {
    this.driveWhenOpen = false;
    this.lane.reset();
  }
}
