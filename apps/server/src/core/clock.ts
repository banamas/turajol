/**
 * Время системы. Вся бизнес-логика берёт «сейчас» только отсюда — никаких Date.now()
 * в сервисах и домене. Это даёт:
 *  - демо-режим: виртуальный день, ускорение ×1…×600, пауза, прыжок во времени;
 *  - воспроизводимые тесты (FixedClock);
 *  - в продакшене — обычное реальное время (speed = 1, без пауз).
 */

export interface Clock {
  now(): number;
}

export interface ClockState {
  now: number;
  speed: number;
  paused: boolean;
}

/** Часы с фиксированным временем — для тестов. */
export class FixedClock implements Clock {
  constructor(private t: number) {}
  now(): number {
    return this.t;
  }
  set(t: number): void {
    this.t = t;
  }
  advance(ms: number): void {
    this.t += ms;
  }
}

/**
 * Виртуальные часы: virtual = anchorVirtual + (real − anchorReal) × speed.
 * При любой смене скорости/паузы «перебазируемся», чтобы время не прыгало.
 */
export class VirtualClock implements Clock {
  private anchorReal: number;
  private anchorVirtual: number;
  private speed: number;
  private paused = false;

  constructor(
    opts: { startAt?: number; speed?: number } = {},
    private readonly realNow: () => number = () => Date.now(),
  ) {
    this.anchorReal = this.realNow();
    this.anchorVirtual = opts.startAt ?? this.anchorReal;
    this.speed = opts.speed ?? 1;
  }

  now(): number {
    if (this.paused) return this.anchorVirtual;
    return Math.round(this.anchorVirtual + (this.realNow() - this.anchorReal) * this.speed);
  }

  private rebase(): void {
    this.anchorVirtual = this.now();
    this.anchorReal = this.realNow();
  }

  setSpeed(speed: number): void {
    if (!(speed > 0) || !Number.isFinite(speed)) throw new Error(`Invalid clock speed: ${speed}`);
    this.rebase();
    this.speed = speed;
  }

  pause(): void {
    if (this.paused) return;
    this.rebase();
    this.paused = true;
  }

  resume(): void {
    if (!this.paused) return;
    this.anchorReal = this.realNow();
    this.paused = false;
  }

  jumpTo(ms: number): void {
    this.anchorVirtual = ms;
    this.anchorReal = this.realNow();
  }

  state(): ClockState {
    return { now: this.now(), speed: this.speed, paused: this.paused };
  }
}

/**
 * «Физическое» время оборудования в демо: реальное время, ускоренное в k раз.
 * Весы и их окно стабилизации живут в реальном масштабе (колебания платформы не зависят от модели),
 * но при демо-ускорении ×60 одно взвешивание за ~9 реальных секунд — это 9 виртуальных минут, и
 * очередь на весовой растёт. Поэтому физика ускоряется умеренно: k = clamp(speed / 10, 1, 12).
 * Токены, коды SMS и задержка шлагбаума по-прежнему считаются в настоящем реальном времени.
 */
export class PhysicsClock implements Clock {
  private anchorReal: number;
  private anchorPhysics: number;
  private factor = 1;
  private readonly listeners = new Set<(factor: number) => void>();

  constructor(private readonly realNow: () => number = () => Date.now()) {
    this.anchorReal = this.realNow();
    this.anchorPhysics = this.anchorReal;
  }

  now(): number {
    return this.anchorPhysics + (this.realNow() - this.anchorReal) * this.factor;
  }

  timeScale(): number {
    return this.factor;
  }

  /** Подстроиться под скорость демо-часов. */
  followDemoSpeed(speed: number): void {
    this.setTimeScale(Math.min(12, Math.max(1, speed / 10)));
  }

  setTimeScale(factor: number): void {
    if (!(factor > 0) || !Number.isFinite(factor)) throw new Error(`Invalid physics time scale: ${factor}`);
    if (factor === this.factor) return;
    this.anchorPhysics = this.now();
    this.anchorReal = this.realNow();
    this.factor = factor;
    for (const l of this.listeners) l(factor);
  }

  onTimeScale(listener: (factor: number) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }
}

export type TickHandler = (now: number, dtMs: number) => void | Promise<void>;

interface Job {
  name: string;
  /** Период в ВИРТУАЛЬНЫХ мс; 0 — на каждом тике. */
  everyMs: number;
  lastRun: number | null;
  handler: TickHandler;
  running: boolean;
}

export interface TickerLogger {
  error(obj: unknown, msg?: string): void;
}

/**
 * Планировщик фоновых задач поверх часов. Один setInterval в реальном времени;
 * каждая задача запускается не чаще своего периода в виртуальном времени.
 * При большом ускорении задача выполняется один раз за тик с актуальным now и dt
 * (без «догоняющих» циклов) — алгоритмы обязаны корректно работать с большим dt.
 * Ошибка одной задачи не останавливает остальные.
 */
export class Ticker {
  private jobs: Job[] = [];
  private timer: NodeJS.Timeout | null = null;

  constructor(
    private readonly clock: Clock,
    private readonly log: TickerLogger,
    private readonly tickRealMs = 250,
  ) {}

  every(name: string, everyMs: number, handler: TickHandler): void {
    if (this.jobs.some((j) => j.name === name)) throw new Error(`Duplicate ticker job: ${name}`);
    this.jobs.push({ name, everyMs, lastRun: null, handler, running: false });
  }

  start(): void {
    if (this.timer) return;
    this.timer = setInterval(() => void this.tick(), this.tickRealMs);
    this.timer.unref?.();
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  /** Сбросить «последний запуск» (после сброса демо / прыжка во времени). */
  resetSchedule(): void {
    for (const j of this.jobs) j.lastRun = null;
  }

  /** Один шаг — публичный для тестов. */
  async tick(): Promise<void> {
    const now = this.clock.now();
    for (const job of this.jobs) {
      if (job.running) continue;
      const due = job.lastRun === null || now - job.lastRun >= job.everyMs || now < job.lastRun;
      if (!due) continue;
      const dt = job.lastRun === null || now < job.lastRun ? 0 : now - job.lastRun;
      job.lastRun = now;
      job.running = true;
      try {
        await job.handler(now, dt);
      } catch (err) {
        this.log.error({ err, job: job.name }, 'ticker job failed');
      } finally {
        job.running = false;
      }
    }
  }
}
