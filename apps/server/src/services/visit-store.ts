/**
 * Единая точка записи визитов. Каждое изменение:
 *   1) проверяет переход статуса по таблице @tz/shared visit-flow;
 *   2) пишет строку визита и запись журнала visit_events в одной транзакции;
 *   3) после коммита — доменное событие 'visit.changed' и SSE 'visit' с полным DTO.
 * Сервисы не обновляют таблицу visits в обход этого класса.
 */
import type { Params, VisitDTO, VisitStatus } from '@tz/shared';
import { VisitTransitionError, assertTransition } from '@tz/shared';
import { invalidTransition, notFound } from '../core/errors';
import { newPassCode } from '../core/ids';
import { getVisitView, loadVisitViews, toVisitDTO } from '../db/mappers';
import { visitEventsRepo, visitsRepo } from '../db/repos';
import type { NewVisitRow, VisitRow } from '../db/types';
import { actorLabel, type Actor, type ServiceContext } from './context';
import { assignStalls } from './parking';
import { ManualQueue } from './manual-queue';
import { queueOrder, queuePositions, type QueueRules } from './queue';
import type { SettingsService } from './settings';
import type { StockService } from './stock';

export interface VisitChange {
  readonly actor: Actor;
  /** Короткий код причины: 'book', 'depart', 'gps', 'planner.move_later'… — для журнала и событий. */
  readonly cause: string;
  /** Дополнительные данные записи журнала. */
  readonly data?: Params;
}

/** Поля визита, которые меняют сервисы (статус — только через transition). */
export type VisitFields = Partial<Omit<NewVisitRow, 'id' | 'seq' | 'createdAt' | 'updatedAt' | 'status'>>;

export type NewVisit = Omit<
  NewVisitRow,
  'id' | 'seq' | 'createdAt' | 'updatedAt' | 'passCode' | 'remindersSent' | 'priorityReasons'
> &
  Partial<Pick<NewVisitRow, 'priorityReasons' | 'remindersSent'>> & { id: string };

/** Позиция в очереди на въезд есть только у ожидающих у завода: прибывших и вызванных. */
function isQueued(v: Pick<VisitRow, 'status'>): boolean {
  return v.status === 'arrived' || v.status === 'called';
}

const NO_POSITIONS: ReadonlyMap<string, number> = new Map();

/** Сколько машино-мест на стоянке, если ГИС-слой не передан (демо-завод: 60). */
const DEFAULT_STALL_COUNT = 60;

/** Позиции в очереди и закреплённые машино-места ожидающих у завода. */
interface WaitingInfo {
  readonly positions: ReadonlyMap<string, number>;
  readonly stalls: ReadonlyMap<string, number>;
  /** Ждущие, чьё место в очереди закрепил диспетчер. */
  readonly pinned: ReadonlySet<string>;
}

const NO_WAITING: WaitingInfo = { positions: NO_POSITIONS, stalls: NO_POSITIONS, pinned: new Set() };

/** Статусы, при переходе в которые сдвигается очередь ожидающих у завода. */
const QUEUE_AFFECTING: readonly VisitStatus[] = ['arrived', 'called', 'at_gate', 'cancelled', 'no_show'];

export class VisitStore {
  private readonly pendingPublish = new Set<string>();
  /**
   * Закреплённые машино-места (visitId → номер). Живут в памяти: после перезапуска сервера места
   * раздаются заново по времени приезда — для стоянки у ворот этого достаточно.
   */
  private stallMemo: ReadonlyMap<string, number> = new Map();

  constructor(
    private readonly ctx: ServiceContext,
    private readonly settings: SettingsService,
    private readonly stock: StockService,
    private readonly stallCount: number = DEFAULT_STALL_COUNT,
  ) {
    this.manual = new ManualQueue(ctx);
  }

  /** Ручной порядок очереди, заданный диспетчером. */
  readonly manual: ManualQueue;

  find(id: string): VisitRow | null {
    return visitsRepo.getById(this.ctx.db, id);
  }

  get(id: string): VisitRow {
    const row = this.find(id);
    if (!row) throw notFound('visit', id);
    return row;
  }

  create(input: NewVisit, change: VisitChange): VisitRow {
    return this.ctx.uow.run(() => {
      const now = this.ctx.clock.now();
      const row = visitsRepo.insert(this.ctx.db, {
        priorityReasons: [],
        remindersSent: [],
        ...input,
        seq: visitsRepo.nextSeq(this.ctx.db),
        passCode: newPassCode(),
        createdAt: now,
        updatedAt: now,
      });
      this.journal(row.id, 'status', change, { from: null, to: row.status });
      this.afterChange(row, null, change.cause);
      return row;
    });
  }

  /** Смена статуса (с проверкой перехода) и полей визита. */
  transition(id: string, to: VisitStatus, fields: VisitFields, change: VisitChange): VisitRow {
    return this.ctx.uow.run(() => {
      const current = this.get(id);
      try {
        assertTransition(current.status, to);
      } catch (err) {
        if (err instanceof VisitTransitionError) throw invalidTransition(err.from, err.to);
        throw err;
      }
      const row = visitsRepo.update(this.ctx.db, id, { ...fields, status: to, updatedAt: this.ctx.clock.now() });
      this.journal(id, 'status', change, { from: current.status, to });
      this.afterChange(row, current.status, change.cause);
      return row;
    });
  }

  /**
   * Изменение без смены статуса. eventType — тип записи журнала; null — не журналировать
   * (частые технические обновления: прогноз прибытия по GPS).
   */
  update(id: string, fields: VisitFields, change: VisitChange, eventType: string | null): VisitRow {
    return this.ctx.uow.run(() => {
      const current = this.get(id);
      const row = visitsRepo.update(this.ctx.db, id, { ...fields, updatedAt: this.ctx.clock.now() });
      if (eventType !== null) this.journal(id, eventType, change, {});
      this.afterChange(row, current.status, change.cause);
      return row;
    });
  }

  /** Запись журнала без изменения строки визита (подтверждения, ответы водителя). */
  note(id: string, eventType: string, change: VisitChange): void {
    this.ctx.uow.run(() => this.journal(id, eventType, change, {}));
  }

  dto(id: string): VisitDTO {
    const view = getVisitView(this.ctx.db, id);
    if (!view) throw notFound('visit', id);
    const info = isQueued(view.visit) ? this.waiting() : NO_WAITING;
    return toVisitDTO(view, info.positions.get(id) ?? null, info.stalls.get(id) ?? null, info.pinned.has(id));
  }

  dtos(rows: readonly VisitRow[]): VisitDTO[] {
    if (rows.length === 0) return [];
    // Очередь считаем, только если среди визитов есть ожидающие: GPS-пинг машины в пути
    // публикует её DTO каждые полминуты, и выборка всех активных визитов здесь не нужна.
    const info = rows.some(isQueued) ? this.waiting() : NO_WAITING;
    return loadVisitViews(this.ctx.db, rows).map((view) =>
      toVisitDTO(
        view,
        info.positions.get(view.visit.id) ?? null,
        info.stalls.get(view.visit.id) ?? null,
        info.pinned.has(view.visit.id),
      ),
    );
  }

  /** Позиции в очереди на въезд среди прибывших и вызванных. */
  positions(): Map<string, number> {
    const waiting = visitsRepo.listActive(this.ctx.db).filter(isQueued);
    return queuePositions(waiting, this.queueRules());
  }

  /** Ждущие на стоянке (не вызванные) в порядке очереди и кто из них закреплён диспетчером. */
  parkingQueue(): { order: string[]; pinned: Set<string> } {
    const waiting = visitsRepo.listActive(this.ctx.db).filter((v) => v.status === 'arrived');
    const order = queueOrder(waiting, this.queueRules());
    const manual = new Set(this.manual.ids());
    return { order, pinned: new Set(order.filter((id) => manual.has(id))) };
  }

  /** Порядок очереди изменился у всех ждущих (ручная перестановка) — разослать их DTO. */
  publishQueue(): void {
    this.ctx.uow.afterCommit(() => {
      const waiting = visitsRepo.listActive(this.ctx.db).filter(isQueued);
      for (const dto of this.dtos(waiting)) this.ctx.bus.publish('visit', dto);
    }, 'visit-store:queue');
  }

  /** Очередь и машино-места одной выборкой ожидающих (места закрепляются за рейсом — см. parking.ts). */
  private waiting(): WaitingInfo {
    const waiting = visitsRepo.listActive(this.ctx.db).filter(isQueued);
    this.stallMemo = assignStalls(this.stallMemo, waiting, this.stallCount);
    const manual = new Set(this.manual.ids());
    return {
      positions: queuePositions(waiting, this.queueRules()),
      stalls: this.stallMemo,
      pinned: new Set(waiting.filter((v) => v.status === 'arrived' && manual.has(v.id)).map((v) => v.id)),
    };
  }

  queueRules(): QueueRules {
    return {
      now: this.ctx.clock.now(),
      callAheadMin: this.settings.get().callAheadMin,
      urgency: (materialId) => this.stock.urgency(materialId),
      fairness: this.ctx.params.fairness,
      manual: this.manual.ids(),
    };
  }

  private journal(visitId: string, type: string, change: VisitChange, base: Params): void {
    visitEventsRepo.append(this.ctx.db, {
      visitId,
      at: this.ctx.clock.now(),
      type,
      actor: actorLabel(change.actor),
      data: { ...base, ...change.data },
    });
  }

  private afterChange(row: VisitRow, prevStatus: VisitStatus | null, cause: string): void {
    const event = { visitId: row.id, prevStatus, status: row.status, cause };
    this.ctx.uow.afterCommit(() => this.ctx.bus.emit('visit.changed', event));
    this.pendingPublish.add(row.id);
    this.ctx.uow.afterCommit(() => this.flushPublishes(), 'visit-store:publish');
  }

  /** Пачкой: DTO всех изменённых за транзакцию визитов и одна выборка очереди на всех. */
  private flushPublishes(): void {
    const ids = [...this.pendingPublish];
    this.pendingPublish.clear();
    // Позиции в очереди меняются у всех ожидающих, когда кто-то въезжает или приезжает.
    const rows = visitsRepo.listByIds(this.ctx.db, ids);
    const touchedQueue = rows.some((r) => QUEUE_AFFECTING.includes(r.status));
    const waiting = touchedQueue
      ? visitsRepo.listActive(this.ctx.db).filter((v) => (v.status === 'arrived' || v.status === 'called') && !ids.includes(v.id))
      : [];
    for (const dto of this.dtos([...rows, ...waiting])) this.ctx.bus.publish('visit', dto);
  }
}
