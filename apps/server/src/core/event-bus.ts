/**
 * Шина событий процесса.
 *  - publish(): события для клиентов (SSE) — типы из @tz/shared ServerEventMap;
 *  - emit()/on(): внутренние доменные события, чтобы сервисы не зависели друг от друга
 *    напрямую (например, AlertService слушает 'weighing.completed').
 * Обработчики вызываются синхронно; исключение в одном не мешает остальным.
 */
import type { ServerEvent, ServerEventMap, ServerEventType, VisitStatus } from '@tz/shared';

export interface DomainEventMap {
  /** Визит создан или изменился статус/слот/ETA. */
  'visit.changed': { visitId: string; prevStatus: VisitStatus | null; status: VisitStatus; cause: string };
  /** Завершено второе взвешивание, посчитаны нетто и вердикт. */
  'weighing.completed': { visitId: string };
  /** Взвешивание зафиксировано (любое: 1-е, 2-е, контрольное). */
  'weighing.captured': { visitId: string; seq: number; kg: number; manual: boolean };
  'plate.read': { readId: string; gateId: string };
  'stock.changed': { materialId: string };
  'settings.changed': Record<string, never>;
  'demo.reset': Record<string, never>;
}
export type DomainEventType = keyof DomainEventMap;

type Listener<T> = (payload: T) => void;

export interface BusLogger {
  error(obj: unknown, msg?: string): void;
}

export class EventBus {
  private clientListeners = new Set<Listener<ServerEvent>>();
  private domainListeners = new Map<DomainEventType, Set<Listener<unknown>>>();

  constructor(private readonly log: BusLogger) {}

  /** Отправить событие клиентам (через SSE-хаб). */
  publish<K extends ServerEventType>(type: K, data: ServerEventMap[K]): void {
    const event = { type, data } as ServerEvent;
    for (const l of this.clientListeners) {
      try {
        l(event);
      } catch (err) {
        this.log.error({ err, type }, 'client event listener failed');
      }
    }
  }

  /** Подписка на клиентские события (SSE-хаб). Возвращает отписку. */
  subscribeClient(listener: Listener<ServerEvent>): () => void {
    this.clientListeners.add(listener);
    return () => this.clientListeners.delete(listener);
  }

  emit<K extends DomainEventType>(type: K, payload: DomainEventMap[K]): void {
    const set = this.domainListeners.get(type);
    if (!set) return;
    for (const l of set) {
      try {
        l(payload);
      } catch (err) {
        this.log.error({ err, type }, 'domain event listener failed');
      }
    }
  }

  on<K extends DomainEventType>(type: K, listener: Listener<DomainEventMap[K]>): () => void {
    let set = this.domainListeners.get(type);
    if (!set) {
      set = new Set();
      this.domainListeners.set(type, set);
    }
    set.add(listener as Listener<unknown>);
    return () => set.delete(listener as Listener<unknown>);
  }
}
