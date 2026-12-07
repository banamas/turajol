/**
 * Живой демо-симулятор: при старте и после сброса демо генерирует сегодняшний день и «прогревает»
 * его до текущего момента (07:40) через отдельный экземпляр сервисов на мгновенном железе, затем
 * передаёт состояние живому движку. Дальше движок шагает задачей Ticker на каждом тике (×1…×120)
 * и двигает машины через живые сервисы и симуляторы адаптеров. Сценарии пульта — DemoScenarioRunner.
 */
import type { DemoScenario } from '@tz/shared';
import type { SimAdapters } from '../adapters';
import type { Clock, Ticker } from '../core/clock';
import type { EventBus } from '../core/event-bus';
import type { DemoScenarioResult, DemoScenarioRunner, Services } from '../services';
import type { Logger } from '../services/context';
import { firstEventAt, planForDay, plannedTripCount, type DayPlan } from './day-plan';
import { SimEngine, type EngineState } from './engine';
import { HeadlessDay, warmUpSchedule } from './headless';
import { liveHardware, type SimHardware } from './hardware';
import { runScenario } from './scenarios';
import { SimWorld } from './world';

/** Тик дольше этого — в журнал: при ×120 и ~125 машинах он должен оставаться лёгким. */
const SLOW_TICK_MS = 30;
const SLOW_TICK_LOG_EVERY = 100;
/** Пингов за минуту прогрева: утро проигрывается за секунды, прогнозу ИИ хватает и редких пингов. */
const WARM_UP_PING_BUDGET = 3;

export interface SimulatorDeps {
  readonly services: Services;
  /** Ручки симуляторов адаптеров (есть только в демо). */
  readonly sim: SimAdapters;
  readonly clock: Clock;
  readonly ticker: Ticker;
  readonly bus: EventBus;
  readonly log: Logger;
}

export interface Simulator extends DemoScenarioRunner {
  /** Сгенерировать сегодняшний день, прогреть его до текущего момента и запустить движение. */
  start(): void;
  stop(): void;
}

export function createSimulator(deps: SimulatorDeps): Simulator {
  return new LiveSimulator(deps);
}

class LiveSimulator implements Simulator {
  private readonly world = SimWorld.shared();
  private readonly hardware: SimHardware;
  private engine: SimEngine | null = null;
  private running = false;
  private jobRegistered = false;
  private offReset: (() => void) | null = null;
  private slowTicks = 0;

  constructor(private readonly deps: SimulatorDeps) {
    this.hardware = liveHardware(deps.sim);
  }

  start(): void {
    if (this.running) return;
    this.running = true;
    this.generateDay();
    if (!this.jobRegistered) {
      this.deps.ticker.every('simulator', 0, (now) => this.tick(now));
      this.jobRegistered = true;
    }
    this.offReset = this.deps.bus.on('demo.reset', () => this.generateDay());
  }

  stop(): void {
    this.running = false;
    this.offReset?.();
    this.offReset = null;
    this.engine?.dispose();
    this.engine = null;
  }

  run(scenario: DemoScenario): Promise<DemoScenarioResult> {
    const engine = this.engine;
    if (!engine) return Promise.resolve({ ok: false, visitId: null, plate: null });
    const result = runScenario(engine, scenario, this.deps.clock.now());
    this.deps.log.info({ scenario, ...result }, 'demo scenario');
    return Promise.resolve(result);
  }

  private tick(now: number): void {
    const engine = this.engine;
    if (!this.running || !engine) return;
    const started = performance.now();
    engine.step(now);
    const ms = performance.now() - started;
    if (ms > SLOW_TICK_MS && this.slowTicks++ % SLOW_TICK_LOG_EVERY === 0) {
      this.deps.log.warn({ ms: Math.round(ms), trucks: engine.trucks.length }, 'slow simulator tick');
    }
  }

  /**
   * Новый день: часы на паузе, пока прогрев проигрывает утро до текущего момента, затем живой
   * движок продолжает с того же состояния. На сброс демо — то же самое с нуля.
   */
  private generateDay(): void {
    const controls = this.deps.services.clock.requireControls();
    const wasPaused = controls.state().paused;
    controls.pause();
    const target = this.deps.clock.now();
    const startedReal = performance.now();
    try {
      this.engine?.dispose();
      this.engine = null;
      this.hardware.reset();
      const plan = planForDay(
        this.world,
        this.deps.services.settings.get(),
        this.deps.services.ctx.params.slots,
        target,
      );
      const state = this.warmUp(plan, target);
      this.engine = new SimEngine(
        { services: this.deps.services, bus: this.deps.bus, hardware: this.hardware, log: this.deps.log },
        this.world,
        plan,
        state,
      );
      this.deps.log.info(
        {
          date: plan.dateKey,
          trips: plannedTripCount(plan),
          spares: plan.spares.length,
          bookings: state.stats.bookings,
          warmUpMs: Math.round(performance.now() - startedReal),
        },
        'demo day generated',
      );
    } catch (err) {
      this.deps.log.error({ err }, 'demo day generation failed');
    } finally {
      controls.jumpTo(target);
      if (!wasPaused) controls.resume();
    }
  }

  /** Утро до текущего момента — через отдельный экземпляр сервисов на мгновенном железе. */
  private warmUp(plan: DayPlan, until: number): EngineState {
    const day = new HeadlessDay({
      db: this.deps.services.ctx.db,
      log: this.deps.log,
      params: this.deps.services.ctx.params,
      world: this.world,
      plan,
      startAt: Math.min(firstEventAt(plan), until),
      trafficFactor: (routeId, at) => this.hardware.trafficFactor(routeId, at),
      runStock: false,
      pingBudget: WARM_UP_PING_BUDGET,
    });
    day.runUntil(until, warmUpSchedule(plan));
    return day.release();
  }
}
