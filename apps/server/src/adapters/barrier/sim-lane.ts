/**
 * Симулятор датчиков полосы КПП: индукционная петля перед стрелой и ИК-луч под ней.
 *
 *   машина встала у шлагбаума ──▶ петля занята (по ней срабатывает камера)
 *   поехала под стрелу        ──▶ луч перекрыт ~2 с физического времени, петля ещё под прицепом
 *   проехала                  ──▶ петля и луч свободны (автомат шлагбаума закрывает стрелу)
 *
 * Полоса одна: пока машина под стрелой, следующая ждёт за ней и встаёт на петлю (или сразу едет,
 * если ей уже открыли) через ~1 с после того, как полоса освободилась, — между машинами луч
 * всегда успевает освободиться, и автомат видит каждый проезд. Время — физическое (в демо
 * ускоряется вместе с часами умеренно, как у весов), поэтому длительности делятся на timeScale().
 *
 * Препятствие под стрелой (демо-сценарий): луч перекрыт, а петля свободна — человек, упавший
 * груз. Пока оно там, автомат шлагбаума стрелу не опускает.
 */
import type { LaneDetectorState, LaneDetectors, Unsubscribe } from '../types';

export interface SimLaneOptions {
  /** Во сколько раз физика быстрее реального времени (PhysicsClock в демо; по умолчанию 1). */
  timeScale?: () => number;
  /** Сколько физических мс машина перекрывает ИК-луч. */
  passMs?: number;
  /** Через сколько физических мс следующая машина подъезжает к освободившейся стреле. */
  pullUpMs?: number;
}

export const SIM_LANE_TIMINGS = { passMs: 2_000, pullUpMs: 1_000 } as const;

/** Что сделает машина, ждущая за проезжающей: встанет на петлю или сразу поедет (ей уже открыли). */
type Follower = 'arrive' | 'drive';

export class SimLane implements LaneDetectors {
  readonly hasIrBeam = true;
  /** Машина стоит на петле перед стрелой. */
  private waiting = false;
  /** Машина под стрелой. */
  private passing = false;
  /** Следующая машина за проезжающей. */
  private follower: Follower | null = null;
  /** Под стрелой препятствие (не машина): луч перекрыт, петля свободна. */
  private obstacle = false;
  private passTimer: NodeJS.Timeout | null = null;
  private pullUpTimer: NodeJS.Timeout | null = null;
  private readonly listeners = new Set<(state: LaneDetectorState | null) => void>();
  private readonly timeScale: () => number;
  private readonly passMs: number;
  private readonly pullUpMs: number;

  constructor(options: SimLaneOptions = {}) {
    this.timeScale = options.timeScale ?? (() => 1);
    this.passMs = options.passMs ?? SIM_LANE_TIMINGS.passMs;
    this.pullUpMs = options.pullUpMs ?? SIM_LANE_TIMINGS.pullUpMs;
  }

  read(): LaneDetectorState {
    return { loopOccupied: this.waiting || this.passing, irBeamBlocked: this.passing || this.obstacle };
  }

  /** Под стрелой появилось (true) или убрали (false) препятствие. */
  setObstacle(blocked: boolean): void {
    this.update(() => (this.obstacle = blocked));
  }

  onChange(listener: (state: LaneDetectorState | null) => void): Unsubscribe {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  start(): void {
    // Таймеры заводятся только движением машин.
  }

  stop(): void {
    this.clearTimers();
    this.listeners.clear();
  }

  /** Машина встала у шлагбаума (повторный вызов для той же машины ничего не меняет). */
  vehicleArrived(): void {
    if (this.waiting || this.follower !== null || this.pullUpTimer !== null) return;
    if (this.passing) this.follower = 'arrive';
    else this.update(() => (this.waiting = true));
  }

  /** Машина отъехала с петли, не проезжая (отогнали к будке охраны). */
  vehicleLeft(): void {
    this.follower = null;
    this.cancelPullUp();
    this.update(() => (this.waiting = false));
  }

  /** Машина проезжает под стрелой: стоявшая на петле — сразу, ждущая за другой — когда та проедет. */
  drivePast(): void {
    if (this.passing) {
      this.follower = 'drive';
      return;
    }
    this.cancelPullUp();
    this.startPass();
  }

  /** Полоса пуста, таймеры сброшены (новый демо-день). */
  reset(): void {
    this.clearTimers();
    this.follower = null;
    this.update(() => {
      this.waiting = false;
      this.passing = false;
      this.obstacle = false;
    });
  }

  private startPass(): void {
    this.update(() => {
      this.waiting = false;
      this.passing = true;
    });
    this.passTimer = setTimeout(() => {
      this.passTimer = null;
      this.update(() => (this.passing = false));
      this.pullUpFollower();
    }, this.realMs(this.passMs));
  }

  private pullUpFollower(): void {
    const follower = this.follower;
    this.follower = null;
    if (follower === null) return;
    this.pullUpTimer = setTimeout(() => {
      this.pullUpTimer = null;
      if (follower === 'drive') this.startPass();
      else this.update(() => (this.waiting = true));
    }, this.realMs(this.pullUpMs));
  }

  private realMs(physicsMs: number): number {
    return physicsMs / Math.max(1, this.timeScale());
  }

  private cancelPullUp(): void {
    if (this.pullUpTimer) clearTimeout(this.pullUpTimer);
    this.pullUpTimer = null;
  }

  private clearTimers(): void {
    this.cancelPullUp();
    if (this.passTimer) clearTimeout(this.passTimer);
    this.passTimer = null;
  }

  private update(mutate: () => void): void {
    const before = this.read();
    mutate();
    const after = this.read();
    if (before.loopOccupied === after.loopOccupied && before.irBeamBlocked === after.irBeamBlocked) return;
    for (const listener of [...this.listeners]) listener(after);
  }
}
