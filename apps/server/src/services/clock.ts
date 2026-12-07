/**
 * Часы системы для клиентов: ClockDTO, рассылка раз в секунду реального времени (по ней же
 * клиенты понимают, что поток событий жив) и управление виртуальным временем в демо.
 */
import type { ClockDTO } from '@tz/shared';
import type { Connectivity } from '../adapters';
import type { Clock, ClockState } from '../core/clock';
import { AppError } from '../core/errors';
import type { EventBus } from '../core/event-bus';

/** Управление виртуальными часами (VirtualClock); null — часы не управляются (тесты, прод). */
export interface ClockControls {
  setSpeed(speed: number): void;
  pause(): void;
  resume(): void;
  jumpTo(ms: number): void;
  state(): ClockState;
}

export interface ClockChange {
  speed?: number;
  paused?: boolean;
  jumpToMs?: number;
}

const BROADCAST_INTERVAL_MS = 1_000;

export class ClockService {
  private timer: NodeJS.Timeout | null = null;

  constructor(
    private readonly clock: Clock,
    private readonly controls: ClockControls | null,
    private readonly connectivity: Connectivity,
    private readonly bus: EventBus,
    private readonly demo: boolean,
  ) {}

  dto(): ClockDTO {
    const state = this.controls?.state();
    return {
      now: this.clock.now(),
      speed: state?.speed ?? 1,
      paused: state?.paused ?? false,
      online: this.connectivity.isOnline(),
      demo: this.demo,
    };
  }

  /** Демо-пульт: скорость, пауза, прыжок во времени. */
  change(change: ClockChange): ClockDTO {
    const controls = this.requireControls();
    if (change.jumpToMs !== undefined) controls.jumpTo(change.jumpToMs);
    if (change.speed !== undefined) controls.setSpeed(change.speed);
    if (change.paused === true) controls.pause();
    if (change.paused === false) controls.resume();
    return this.broadcast();
  }

  /** Опубликовать текущее состояние сразу (после изменения часов или сети). */
  broadcast(): ClockDTO {
    const dto = this.dto();
    this.bus.publish('clock', dto);
    return dto;
  }

  start(): void {
    if (this.timer) return;
    this.timer = setInterval(() => this.broadcast(), BROADCAST_INTERVAL_MS);
    this.timer.unref();
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  requireControls(): ClockControls {
    if (!this.demo || !this.controls) throw new AppError('demo_only', 'Clock is controlled only in demo mode');
    return this.controls;
  }
}
