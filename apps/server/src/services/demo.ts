/**
 * Демо-пульт: часы, «интернет выключен», сброс дня, сценарии для жюри и «довезти до завода».
 * Сценарии исполняет симулятор (apps/server/src/sim) через интерфейс DemoScenarioRunner:
 * он подключается после создания сервисов (setScenarioRunner), пока его нет — ok: false.
 */
import type { ClockDTO, DemoScenario, VisitDTO } from '@tz/shared';
import { atLocalTime, startOfLocalDay } from '@tz/shared';
import type { Connectivity } from '../adapters';
import { AppError } from '../core/errors';
import { clearOperationalData } from '../db/repos';
import { getSeedMeta } from '../db/seed';
import type { ClockChange, ClockService } from './clock';
import { SYSTEM_ACTOR, type ServiceContext } from './context';
import type { SettingsService } from './settings';
import type { TrackingService } from './tracking';
import type { VisitStore } from './visit-store';

export interface DemoScenarioResult {
  ok: boolean;
  /** Визит, на котором разыгран сценарий (для подсветки на экране). */
  visitId: string | null;
  plate: string | null;
}

/** Исполнитель сценариев демо — реализует симулятор. */
export interface DemoScenarioRunner {
  run(scenario: DemoScenario): Promise<DemoScenarioResult>;
}

/** Начало демо-дня: «ЧЧ:ММ» по заводу в день now, а «now» — сам момент now (режим показа, реальное время). */
export function demoDayStart(now: number, startAt: string, utcOffsetMin: number): number {
  return startAt === 'now' ? now : atLocalTime(now, startAt, utcOffsetMin);
}

export interface DemoOptions {
  /** Местное время начала демо-дня, «07:40», или «now». */
  readonly startAt: string;
  readonly speed: number;
  /** Перезапуск фоновых задач после прыжка времени (Ticker.resetSchedule). */
  readonly onReset?: () => void;
}

export class DemoService {
  private runner: DemoScenarioRunner | null = null;

  constructor(
    private readonly ctx: ServiceContext,
    private readonly settings: SettingsService,
    private readonly clock: ClockService,
    private readonly connectivity: Connectivity,
    private readonly visits: VisitStore,
    private readonly tracking: TrackingService,
    private readonly options: DemoOptions,
  ) {}

  setScenarioRunner(runner: DemoScenarioRunner | null): void {
    this.runner = runner;
  }

  changeClock(change: ClockChange): ClockDTO {
    this.requireDemo();
    return this.clock.change(change);
  }

  setInternet(online: boolean): ClockDTO {
    this.requireDemo();
    this.connectivity.setOnline(online);
    return this.clock.broadcast();
  }

  /**
   * Сбросить демо-день: удалить сегодняшние рейсы и всё, что к ним относится (история пилота остаётся),
   * вернуть склад и обучаемые параметры к состоянию после сида, часы — на начало демо-дня.
   *
   * На ×60 виртуальные часы уходят за полночь за минуты, поэтому день сброса — сегодняшний
   * по настоящему времени завода, а очищаем с более раннего из начал суток (виртуальных и реальных):
   * иначе прогон, перешедший в «завтра», оставил бы вчерашние активные рейсы и занятые номера машин.
   */
  reset(): void {
    const controls = this.clock.requireControls();
    const offset = this.settings.get().utcOffsetMin;
    const today = this.ctx.realNow();
    const result = this.ctx.uow.run(() =>
      clearOperationalData(this.ctx.db, { keepHistoryBefore: this.resetCutoff(today, offset) }),
    );
    controls.jumpTo(demoDayStart(today, this.options.startAt, offset));
    controls.setSpeed(this.options.speed);
    controls.resume();
    this.connectivity.setOnline(true);
    this.options.onReset?.();
    this.ctx.log.info(
      { deletedVisits: result.deletedVisits, deletedLiveDrivers: result.deletedLiveDrivers, restored: result.restoredSnapshot },
      'demo reset',
    );
    this.ctx.bus.emit('demo.reset', {});
    this.ctx.bus.publish('reset', { at: this.ctx.clock.now() });
    this.clock.broadcast();
  }

  async scenario(name: DemoScenario): Promise<DemoScenarioResult> {
    this.requireDemo();
    if (!this.runner) return { ok: false, visitId: null, plate: null };
    return this.runner.run(name);
  }

  /** «Довезти до завода»: живой визит сразу на буферную стоянку (без обучения по поездке). */
  arrive(visitId: string): VisitDTO {
    this.requireDemo();
    const visit = this.visits.get(visitId);
    if (visit.status !== 'booked' && visit.status !== 'en_route') {
      throw new AppError('invalid_transition', 'Only a truck on the way can be brought to the plant', { status: visit.status });
    }
    this.tracking.markArrived(visitId, SYSTEM_ACTOR, 'demo.arrive', false);
    return this.visits.dto(visitId);
  }

  /**
   * С какого момента данные считаются демо-днём. Историю пилота из сида не трогаем никогда,
   * даже если виртуальные часы перевели назад, в её дни.
   */
  private resetCutoff(realNow: number, offset: number): number {
    const dayStart = Math.min(startOfLocalDay(this.ctx.clock.now(), offset), startOfLocalDay(realNow, offset));
    const historyTo = getSeedMeta(this.ctx.db)?.historyTo ?? Number.NEGATIVE_INFINITY;
    return Math.max(dayStart, historyTo);
  }

  private requireDemo(): void {
    if (!this.ctx.demo) throw new AppError('demo_only', 'Available only in demo mode');
  }
}
