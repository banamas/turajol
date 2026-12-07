/**
 * Ограничители входа (в памяти процесса, по реальному времени — время передаётся параметром).
 *
 * Перезапуск сервера их обнуляет: злоумышленник перезапустить сервер не может, а у оператора
 * это запасной выход, если на репетиции демо кто-то упёрся в лимит.
 */

/** Ключей больше этого — при следующей записи выбрасываем устаревшие (защита памяти от перебора номеров). */
const PRUNE_THRESHOLD = 1000;

/** «Не больше limit событий за windowMs» по ключу: например, кодов SMS на номер за сутки. */
export class SlidingWindowLimiter {
  private readonly hits = new Map<string, number[]>();

  constructor(
    private readonly limit: number,
    private readonly windowMs: number,
  ) {}

  /** Сколько мс ждать до освобождения места в окне; 0 — можно прямо сейчас. */
  waitMs(key: string, now: number): number {
    const recent = this.recent(key, now);
    if (recent.length < this.limit) return 0;
    const oldest = recent[recent.length - this.limit] ?? now;
    return Math.max(0, oldest + this.windowMs - now);
  }

  record(key: string, now: number): void {
    this.hits.set(key, [...this.recent(key, now), now]);
    if (this.hits.size > PRUNE_THRESHOLD) this.prune(now);
  }

  private recent(key: string, now: number): number[] {
    return (this.hits.get(key) ?? []).filter((t) => now - t < this.windowMs);
  }

  private prune(now: number): void {
    for (const key of [...this.hits.keys()]) {
      if (this.recent(key, now).length === 0) this.hits.delete(key);
    }
  }
}

export interface BackoffPolicy {
  /** Столько ошибок подряд прощается без паузы (опечатки). */
  readonly freeFailures: number;
  /** Пауза после первой «платной» ошибки; дальше удваивается. */
  readonly baseMs: number;
  readonly maxMs: number;
  /** После стольких мс без ошибок счётчик забывается. */
  readonly forgetMs: number;
}

interface FailureState {
  count: number;
  lastAt: number;
  lockedUntil: number;
}

/**
 * Экспоненциальная пауза после неверных попыток по ключу. Ключ — роль и адрес клиента:
 * перебор с одного телефона замедляется, а сотрудник на своём терминале не блокируется.
 */
export class BackoffLimiter {
  private readonly failures = new Map<string, FailureState>();

  constructor(private readonly policy: BackoffPolicy) {}

  /** Сколько мс ждать до следующей попытки; 0 — можно. */
  waitMs(key: string, now: number): number {
    const state = this.current(key, now);
    return state === null ? 0 : Math.max(0, state.lockedUntil - now);
  }

  fail(key: string, now: number): void {
    const count = (this.current(key, now)?.count ?? 0) + 1;
    const paid = count - this.policy.freeFailures;
    const pause = paid > 0 ? Math.min(this.policy.maxMs, this.policy.baseMs * 2 ** (paid - 1)) : 0;
    this.failures.set(key, { count, lastAt: now, lockedUntil: now + pause });
    if (this.failures.size > PRUNE_THRESHOLD) this.prune(now);
  }

  succeed(key: string): void {
    this.failures.delete(key);
  }

  private current(key: string, now: number): FailureState | null {
    const state = this.failures.get(key);
    if (!state) return null;
    if (now - state.lastAt >= this.policy.forgetMs && now >= state.lockedUntil) {
      this.failures.delete(key);
      return null;
    }
    return state;
  }

  private prune(now: number): void {
    for (const key of [...this.failures.keys()]) this.current(key, now);
  }
}
