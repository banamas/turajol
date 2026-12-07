/**
 * День «в пробирке»: отдельный экземпляр сервисов на той же БД, мгновенное железо и FixedClock.
 * Так прогревается демо-день до 07:40 и так тесты прогоняют сутки целиком — через настоящий код
 * сервисов, ИИ и движка симулятора, но без реального времени весов и камеры: секунды, а не часы.
 *
 * Фоновые задачи — те же, что в services/jobs.ts, с тем же периодом в виртуальном времени.
 * Асинхронные задачи (выгрузка в 1С, повтор SMS) здесь не нужны: их доделает живой сервер.
 */
import { HOUR, MINUTE } from '@tz/shared';
import { FixedClock } from '../core/clock';
import { EventBus } from '../core/event-bus';
import type { RootDb } from '../db/client';
import { getSettings } from '../db/settings';
import type { DomainParams } from '../domain/params';
import { createServices, type Services, type ServicesConfig } from '../services';
import type { Logger } from '../services/context';
import type { DayPlan } from './day-plan';
import { SimEngine, type EngineState } from './engine';
import { createFastHardware } from './fast-hardware';
import { rngFor } from './random';
import type { SimWorld } from './world';

/**
 * Конфигурация отдельного экземпляра сервисов. Токены он не выдаёт, поэтому секрет — заглушка
 * (непустой: иначе сервис авторизации стал бы читать и создавать секрет в БД).
 */
const HEADLESS_CONFIG: ServicesConfig = {
  demo: true,
  tokenSecret: 'headless-simulation-has-no-clients-and-issues-no-tokens',
  port: 0,
  demoStart: '07:40',
  demoSpeed: 1,
};

export interface HeadlessDayOptions {
  readonly db: RootDb;
  readonly log: Logger;
  readonly params?: DomainParams;
  readonly world: SimWorld;
  readonly plan: DayPlan;
  readonly startAt: number;
  /** Пробки мира симуляции. */
  readonly trafficFactor: (routeId: string, at: number) => number;
  /**
   * Расход сырья и выпуск цемента по времени. В прогреве выключен: остатки склада демо — это
   * состояние на начало показа, приход машин до 07:40 к ним добавляется.
   */
  readonly runStock: boolean;
  /** GPS-пингов за шаг: пинг — самая дорогая операция мира, их число ограничивает время прогона. */
  readonly pingBudget: number;
  /** Продолжить день с переданного состояния (передача прогрева; в тестах — проверка передачи). */
  readonly initial?: EngineState | null;
}

/** Расписание прогона: шаг часов и период фоновых задач (как в Ticker) в виртуальном времени. */
export interface HeadlessSchedule {
  stepMs(at: number): number;
  jobPeriodMs(at: number): number;
}

export function uniformSchedule(stepMs: number, jobPeriodMs: number = MINUTE): HeadlessSchedule {
  return { stepMs: () => stepMs, jobPeriodMs: () => jobPeriodMs };
}

/**
 * Прогрев утра: до 06:00 в пути только дальние машины — шаг 15 минут, задачи раз в полчаса;
 * с 06:00, когда выезжают утренние рейсы и открывается КПП, — шаг минута, задачи раз в 2 минуты.
 */
export function warmUpSchedule(plan: DayPlan): HeadlessSchedule {
  const busyFrom = plan.dayStart + 6 * HOUR;
  return {
    stepMs: (at) => (at < busyFrom ? 15 * MINUTE : MINUTE),
    jobPeriodMs: (at) => (at < busyFrom ? 30 * MINUTE : 2 * MINUTE),
  };
}

export class HeadlessDay {
  readonly clock: FixedClock;
  readonly bus: EventBus;
  readonly services: Services;
  readonly engine: SimEngine;
  private lastJobsAt: number | null = null;

  constructor(private readonly options: HeadlessDayOptions) {
    this.clock = new FixedClock(options.startAt);
    this.bus = new EventBus(options.log);
    const fast = createFastHardware({
      clock: this.clock,
      log: options.log,
      rng: rngFor(options.plan.dateKey, 'fast-hardware'),
      trafficFactor: options.trafficFactor,
      utcOffsetMin: getSettings(options.db).utcOffsetMin,
    });
    this.services = createServices({
      db: options.db,
      clock: this.clock,
      clockControls: null,
      bus: this.bus,
      log: options.log,
      adapters: fast.adapters,
      config: HEADLESS_CONFIG,
      params: options.params,
      realNow: fast.realNow,
      reactivePlanner: false,
    });
    this.services.weighing.start();
    this.services.gate.start();
    this.engine = new SimEngine(
      {
        services: this.services,
        bus: this.bus,
        hardware: fast.hardware,
        log: options.log,
        pingBudget: options.pingBudget,
      },
      options.world,
      options.plan,
      options.initial ?? null,
    );
  }

  /** Прогнать мир до момента until: часы → фоновые задачи (по их периоду) → симулятор. */
  runUntil(until: number, schedule: HeadlessSchedule): void {
    let t = this.clock.now();
    while (t < until) {
      const next = Math.min(until, t + Math.max(1_000, schedule.stepMs(t)));
      this.clock.set(next);
      this.runJobs(next, schedule.jobPeriodMs(next));
      this.engine.step(next);
      t = next;
    }
  }

  /**
   * Передать день живому движку: машины на платформах съезжают (вес уже зафиксирован),
   * подписки этого экземпляра снимаются. Сам экземпляр после этого не используется.
   */
  release(): EngineState {
    this.engine.floor.drainPlatforms(this.clock.now(), this.engine.ctx);
    const state = this.engine.snapshot();
    this.engine.dispose();
    this.services.stop();
    return state;
  }

  private runJobs(now: number, periodMs: number): void {
    const dt = this.lastJobsAt === null ? 0 : now - this.lastJobsAt;
    if (this.lastJobsAt !== null && dt < periodMs) return;
    this.lastJobsAt = now;
    const s = this.services;
    this.job('planner', () => s.planner.tick(now));
    this.job('reminders', () => s.reminders.run(now));
    if (this.options.runStock) this.job('stock', () => s.stock.tick(dt));
    this.job('auto-exit', () => s.completion.autoCompleteExits(now));
  }

  /** Как Ticker: ошибка одной задачи не останавливает остальные. */
  private job(name: string, fn: () => void): void {
    try {
      fn();
    } catch (err) {
      this.options.log.error({ err, job: name }, 'headless job failed');
    }
  }
}
