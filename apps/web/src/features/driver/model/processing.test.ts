import { MINUTE } from '@tz/shared';
import { describe, expect, it } from 'vitest';
import { makeVisit, T0 } from './fixtures';
import { processingElapsedMs } from './processing';

describe('processingElapsedMs — сколько идёт разгрузка', () => {
  const started = makeVisit({ status: 'processing', times: { ...makeVisit().times, processingAt: T0 } });

  it('считает от съезда с весов до сейчас', () => {
    expect(processingElapsedMs(started, T0 + 7 * MINUTE)).toBe(7 * MINUTE);
  });

  it('часы телефона чуть отстают — не уходит в минус', () => {
    expect(processingElapsedMs(started, T0 - 5_000)).toBe(0);
  });

  it('на других этапах и без времени начала — нет значения', () => {
    expect(processingElapsedMs({ ...started, status: 'weigh_in' }, T0 + MINUTE)).toBeNull();
    expect(processingElapsedMs(makeVisit({ status: 'processing' }), T0 + MINUTE)).toBeNull();
  });
});
