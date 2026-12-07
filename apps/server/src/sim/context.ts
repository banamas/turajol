/**
 * Общий контекст агентов симулятора: сервисы (живые или прогрева), железо, мир, план дня
 * и учёт обращений к сервисам. Агенты не хранят ссылок на сервисы — контекст приходит в каждый
 * шаг, поэтому состояние машин после прогрева передаётся живому движку как есть.
 */
import type { ErrorCode } from '@tz/shared';
import { isAppError } from '../core/errors';
import type { Services } from '../services';
import type { Logger } from '../services/context';
import type { CargoPlan } from './cargo';
import type { DayPlan } from './day-plan';
import type { DemoFaults } from './faults';
import type { SimHardware } from './hardware';
import type { DriveEnv } from './motion';
import type { WaybillDesk } from './waybill-desk';
import type { SimWorld } from './world';

/**
 * Сколько GPS-пингов за шаг. Пинг — это транзакция и публикация визита (~2 мс): при ×120 и десятках
 * машин в пути пинги растягиваются (не чаще раза в минуту виртуального времени), а тик остаётся лёгким.
 */
export const LIVE_PING_BUDGET = 6;

export class PingBudget {
  private left: number;

  constructor(private readonly perStep: number) {
    this.left = perStep;
  }

  refill(): void {
    this.left = this.perStep;
  }

  take(): boolean {
    if (this.left <= 0) return false;
    this.left -= 1;
    return true;
  }
}

/** Счётчики для тестов и журнала: сколько отказов сервисов и каких. */
export class SimStats {
  readonly serviceErrors = new Map<ErrorCode, number>();
  unexpectedErrors = 0;
  bookings = 0;
  scenarioRuns = 0;

  count(code: ErrorCode): void {
    this.serviceErrors.set(code, (this.serviceErrors.get(code) ?? 0) + 1);
  }

  errorsOf(code: ErrorCode): number {
    return this.serviceErrors.get(code) ?? 0;
  }
}

export interface SimContext {
  readonly services: Services;
  readonly hardware: SimHardware;
  readonly world: SimWorld;
  readonly plan: DayPlan;
  readonly desk: WaybillDesk;
  readonly env: DriveEnv;
  readonly log: Logger;
  readonly pings: PingBudget;
  readonly stats: SimStats;
  /** Демо-неисправности оборудования (сценарии пульта для жюри). */
  readonly faults: DemoFaults;
  /** Груз визита: у машин симулятора — по плану рейса, у живых — по справочнику и накладной. */
  cargoOf(visitId: string): CargoPlan;
}

/**
 * Обращение к сервису «как человек»: отказ сервиса (окно заняли, визит уже изменил диспетчер)
 * — обычная гонка живого завода, её записываем и продолжаем; ошибка кода — в журнал ошибок.
 */
export function attempt<T>(ctx: Pick<SimContext, 'log' | 'stats'>, what: string, fn: () => T): T | null {
  try {
    return fn();
  } catch (err) {
    if (isAppError(err)) {
      ctx.stats.count(err.code);
      ctx.log.warn(
        { what, code: err.code, details: err.details, message: err.message },
        'simulator action rejected',
      );
      return null;
    }
    ctx.stats.unexpectedErrors += 1;
    ctx.log.error({ err, what }, 'simulator action failed');
    return null;
  }
}
