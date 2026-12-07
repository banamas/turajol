/** Ограничители входа: скользящее окно (коды SMS на номер) и экспоненциальная пауза (неверные PIN). */
import { describe, expect, it } from 'vitest';
import { BackoffLimiter, SlidingWindowLimiter } from '../../src/services/auth-limits';

describe('ограничители', () => {
  it('скользящее окно: N событий за период, место освобождается по старейшему', () => {
    const limiter = new SlidingWindowLimiter(2, 1000);
    limiter.record('a', 0);
    limiter.record('a', 400);
    expect(limiter.waitMs('a', 500)).toBe(500);
    expect(limiter.waitMs('b', 500)).toBe(0);
    expect(limiter.waitMs('a', 1000)).toBe(0);
  });

  it('пауза удваивается после бесплатных ошибок, упирается в максимум и забывается', () => {
    const limiter = new BackoffLimiter({ freeFailures: 2, baseMs: 100, maxMs: 300, forgetMs: 10_000 });
    limiter.fail('k', 0);
    limiter.fail('k', 0);
    expect(limiter.waitMs('k', 0)).toBe(0);
    limiter.fail('k', 0);
    expect(limiter.waitMs('k', 0)).toBe(100);
    limiter.fail('k', 100);
    expect(limiter.waitMs('k', 100)).toBe(200);
    limiter.fail('k', 300);
    expect(limiter.waitMs('k', 300)).toBe(300);
    // Долго без ошибок — счётчик забыт, снова бесплатные попытки.
    limiter.fail('k', 20_000);
    expect(limiter.waitMs('k', 20_000)).toBe(0);
    limiter.fail('k', 20_000);
    limiter.fail('k', 20_000);
    expect(limiter.waitMs('k', 20_000)).toBe(100);
    limiter.succeed('k');
    expect(limiter.waitMs('k', 20_000)).toBe(0);
  });
});
