/**
 * Общий контекст сервисов: БД, часы, шина, логгер, параметры домена и «единица работы».
 *
 * Правило слоя: каждое изменение данных идёт через ctx.uow.run(() => …) — транзакция SQLite,
 * а всё, что «наружу» (SSE, доменные события, отправка SMS), откладывается через
 * ctx.uow.afterCommit(…) и выполняется только после успешного коммита самой внешней транзакции.
 * Так клиенты никогда не увидят изменение, которое затем откатилось.
 */
import type { StaffRole } from '@tz/shared';
import type { Clock } from '../core/clock';
import type { EventBus } from '../core/event-bus';
import type { RootDb } from '../db/client';
import type { DomainParams } from '../domain/params';

/** Логгер в стиле pino: `log.warn({ err }, 'msg')`. Fastify-логгер ему соответствует. */
export interface Logger {
  debug(obj: unknown, msg?: string): void;
  info(obj: unknown, msg?: string): void;
  warn(obj: unknown, msg?: string): void;
  error(obj: unknown, msg?: string): void;
}

/**
 * Кто выполняет действие. Симулятор демо ведёт себя как водитель, камера или весовщик,
 * но в журнале помечается как 'sim' — так жюри и диспетчер отличают живые действия от модели.
 */
export type Actor =
  | { readonly kind: 'driver'; readonly driverId: string }
  | { readonly kind: 'staff'; readonly userId: string; readonly role: StaffRole }
  | { readonly kind: 'ai' | 'system' | 'gate' | 'scale' | 'sim' };

export const AI_ACTOR: Actor = { kind: 'ai' };
export const SYSTEM_ACTOR: Actor = { kind: 'system' };
export const SIM_ACTOR: Actor = { kind: 'sim' };

/** Метка исполнителя для журнала visit_events (driver | dispatcher | ai | system | gate | scale | sim). */
export function actorLabel(actor: Actor): string {
  if (actor.kind !== 'staff') return actor.kind;
  return actor.role === 'manager' || actor.role === 'admin' ? 'dispatcher' : actor.role;
}

/** Кем принято решение ИИ-журнала: 'ai' или id сотрудника (AiDecisionDTO.by). */
export function decisionBy(actor: Actor): string {
  return actor.kind === 'staff' ? actor.userId : actor.kind === 'driver' ? actor.driverId : 'ai';
}

interface Effect {
  readonly key: string | null;
  readonly run: () => void;
}

/**
 * Транзакция с отложенными побочными эффектами. Вложенные run() становятся точками сохранения
 * (better-sqlite3 так устроен); эффекты откатившейся вложенной части отбрасываются.
 */
export class UnitOfWork {
  private depth = 0;
  private effects: Effect[] = [];
  private readonly keys = new Set<string>();

  constructor(
    private readonly db: RootDb,
    private readonly log: Logger,
  ) {}

  run<T>(fn: () => T): T {
    const mark = this.effects.length;
    this.depth++;
    let result: T;
    try {
      result = this.db.transaction(() => fn());
    } catch (err) {
      this.depth--;
      this.dropEffectsFrom(mark);
      throw err;
    }
    this.depth--;
    if (this.depth === 0) this.flush();
    return result;
  }

  /**
   * Выполнить после коммита самой внешней транзакции (вне транзакции — сразу).
   * key — схлопывает повторы: один эффект на ключ за транзакцию.
   */
  afterCommit(run: () => void, key: string | null = null): void {
    if (this.depth === 0) {
      this.safely(run);
      return;
    }
    if (key !== null) {
      if (this.keys.has(key)) return;
      this.keys.add(key);
    }
    this.effects.push({ key, run });
  }

  private dropEffectsFrom(mark: number): void {
    for (const e of this.effects.splice(mark)) if (e.key !== null) this.keys.delete(e.key);
  }

  private flush(): void {
    // Эффекты могут сами открывать транзакции и добавлять новые эффекты — обрабатываем до пустой очереди.
    while (this.effects.length > 0) {
      const batch = this.effects;
      this.effects = [];
      this.keys.clear();
      for (const e of batch) this.safely(e.run);
    }
  }

  private safely(run: () => void): void {
    try {
      run();
    } catch (err) {
      this.log.error({ err }, 'after-commit effect failed');
    }
  }
}

export interface ServiceContext {
  readonly db: RootDb;
  /** Время системы (в демо — виртуальное). Все окна, слоты и журналы — по нему. */
  readonly clock: Clock;
  /**
   * Реальное время. Нужно там, где процесс идёт в масштабе человека или железа, а не модели:
   * срок кода из SMS, срок токена, окно стабилизации весов, задержка шлагбаума.
   */
  readonly realNow: () => number;
  /**
   * Время физики весов: окно стабилизации показаний. В проде = realNow; в демо ускоряется
   * вместе с часами (PhysicsClock), чтобы весовая успевала за ускоренным днём.
   */
  readonly physicsNow: () => number;
  /** Во сколько раз виртуальное время быстрее реального (демо-ускорение; в проде 1). */
  readonly timeScale: () => number;
  readonly bus: EventBus;
  readonly log: Logger;
  readonly params: DomainParams;
  readonly uow: UnitOfWork;
  /** DEMO_MODE: модель завода, демо-пульт; без showcase ещё вход без PIN и код из SMS в ответе. */
  readonly demo: boolean;
  /** SHOWCASE: модель завода фоном, но вход по PIN, настоящие SMS и интерфейс без демо-элементов. */
  readonly showcase?: boolean;
  /** STAFF_PIN=false — вход персонала по роли без PIN; остальное поведение не меняется. */
  readonly staffPin?: boolean;
}

/** Упрощения демо (вход без PIN, код из SMS на экране) — только в демо и не в режиме показа. */
export function demoShortcuts(ctx: Pick<ServiceContext, 'demo' | 'showcase'>): boolean {
  return ctx.demo && ctx.showcase !== true;
}

/**
 * Нужен ли PIN для входа персонала: нет в демо-упрощениях; при STAFF_PIN=false — только администратору
 * (пульт модели завода: сброс дня и часы меняют картину у всех, кто смотрит систему).
 * Без роли — признак для рабочих мест (его видит клиент).
 */
export function staffPinRequired(ctx: Pick<ServiceContext, 'demo' | 'showcase' | 'staffPin'>, role?: string): boolean {
  if (demoShortcuts(ctx)) return false;
  return ctx.staffPin !== false || role === 'admin';
}

/** Живому человеку на ответ нужно не меньше этого реального времени, как бы ни было ускорено демо. */
export const HUMAN_RESPONSE_FLOOR_REAL_MS = 3 * 60_000;

/**
 * Окно ожидания ответа человека в виртуальном времени. Для машин симулятора — как задано (они
 * отвечают в модельном времени), для живых водителей — не меньше 3 реальных минут: при демо-ускорении
 * ×30 «15 минут» вызова — это полминуты, и жюри не успело бы поднести номер к камере.
 * В проде (×1) окно не меняется: 15 минут и так больше трёх.
 */
export function humanWindowMs(ctx: Pick<ServiceContext, 'timeScale'>, virtualMs: number, live: boolean): number {
  if (!live) return virtualMs;
  return Math.max(virtualMs, HUMAN_RESPONSE_FLOOR_REAL_MS * ctx.timeScale());
}
