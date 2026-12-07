/**
 * Какие запросы устаревают от какого события сервера (docs/ARCHITECTURE.md §8)
 * и как применять это без «шторма» перезапросов.
 */
import type { QueryClient, QueryKey } from '@tanstack/react-query';
import type { ServerEvent } from '@tz/shared';
import { qk } from './queryKeys';

/** 'all' — устарело всё (сброс демо, смена настроек). */
export type InvalidationPlan = readonly QueryKey[] | 'all';

export function invalidationFor(event: ServerEvent): InvalidationPlan {
  switch (event.type) {
    case 'visit':
      return [qk.snapshot, qk.driver.all, qk.gateAll, qk.scaleAll, qk.visit(event.data.id)];
    case 'alert':
    case 'ai_decision':
      // Карточка рейса показывает тревоги и решения ИИ по своему визиту — её тоже обновляем.
      return event.data.visitId
        ? [qk.snapshot, qk.alerts, qk.decisions, qk.visit(event.data.visitId)]
        : [qk.snapshot, qk.alerts, qk.decisions];
    case 'plate_read':
      return event.data.matchedVisitId
        ? [qk.gateAll, qk.snapshot, qk.visit(event.data.matchedVisitId)]
        : [qk.gateAll, qk.snapshot];
    case 'gate':
      return [qk.gateAll, qk.snapshot];
    case 'sms':
      return [qk.sms];
    case 'notification':
      return [qk.driver.notifications, qk.driver.current];
    case 'stock':
      // Остатки входят в снимок диспетчера (прогноз склада).
      return [qk.snapshot];
    case 'reset':
    case 'settings':
      return 'all';
    case 'clock':
    case 'scale':
      // Живые потоки идут в lib/store, а не через запросы.
      return [];
  }
}

/**
 * Копит ключи и инвалидирует их пачкой не чаще раза в delayMs.
 *
 * Зачем: при ускорении ×10 симулятор шлёт события визитов несколько раз в секунду. Если на каждое
 * сразу перезапрашивать снимок, запросы будут отменять друг друга и экран не обновится вовсе.
 * Поэтому: (1) троттлинг, (2) запрос, который уже летит, не отменяем — его ключ ждёт следующей пачки,
 * чтобы событие, пришедшее во время запроса, всё равно было учтено.
 */
export class InvalidationBatcher {
  private readonly pending = new Map<string, QueryKey>();
  private timer: ReturnType<typeof setTimeout> | null = null;

  constructor(
    private readonly queryClient: QueryClient,
    private readonly delayMs = 500,
  ) {}

  add(keys: readonly QueryKey[]): void {
    for (const key of keys) this.pending.set(JSON.stringify(key), key);
    this.schedule();
  }

  /** Всё и так будет перезапрошено (сброс) — копить незачем. */
  clear(): void {
    this.pending.clear();
  }

  dispose(): void {
    if (this.timer !== null) clearTimeout(this.timer);
    this.timer = null;
    this.pending.clear();
  }

  private schedule(): void {
    if (this.timer !== null || this.pending.size === 0) return;
    this.timer = setTimeout(() => {
      this.timer = null;
      this.flush();
    }, this.delayMs);
  }

  private flush(): void {
    for (const [hash, queryKey] of this.pending) {
      if (this.queryClient.isFetching({ queryKey }) > 0) continue;
      this.pending.delete(hash);
      void this.queryClient.invalidateQueries({ queryKey }, { cancelRefetch: false });
    }
    this.schedule();
  }
}
