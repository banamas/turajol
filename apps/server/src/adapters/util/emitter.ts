import type { AdapterLogger, Unsubscribe } from '../types';

/**
 * Типизированный источник событий адаптера. Подписчики вызываются синхронно;
 * исключение в одном подписчике логируется и не ломает остальных и сам адаптер
 * (иначе ошибка в сервисе остановила бы, например, опрос весов).
 */
export class Emitter<T> {
  private readonly listeners = new Set<(value: T) => void>();

  constructor(
    private readonly log: AdapterLogger,
    private readonly eventName: string,
  ) {}

  on(listener: (value: T) => void): Unsubscribe {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  emit(value: T): void {
    for (const listener of [...this.listeners]) {
      try {
        listener(value);
      } catch (err) {
        this.log.error({ err, event: this.eventName }, 'adapter listener failed');
      }
    }
  }
}
