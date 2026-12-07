import { QueryClient } from '@tanstack/react-query';
import type { ServerEvent, VisitDTO } from '@tz/shared';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { InvalidationBatcher, invalidationFor } from './invalidation';

const visitEvent = { type: 'visit', data: { id: 'v1' } as VisitDTO } satisfies ServerEvent;

describe('invalidationFor', () => {
  it('визит → снимок, водитель, КПП, весовая и карточка визита', () => {
    expect(invalidationFor(visitEvent)).toEqual([['snapshot'], ['driver'], ['gate'], ['scale'], ['visit', 'v1']]);
  });

  it('сброс и настройки → всё; часы и вес — мимо запросов', () => {
    expect(invalidationFor({ type: 'reset', data: { at: 1 } })).toBe('all');
    expect(invalidationFor({ type: 'settings', data: { changedAt: 1 } })).toBe('all');
    expect(invalidationFor({ type: 'stock', data: { materialId: 'coal', stockT: 1 } })).toEqual([['snapshot']]);
  });
});

describe('InvalidationBatcher', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('склеивает повторные ключи и не трогает летящий запрос до его завершения', () => {
    vi.useFakeTimers();
    const client = new QueryClient();
    const invalidate = vi.spyOn(client, 'invalidateQueries').mockResolvedValue();
    const fetching = vi.spyOn(client, 'isFetching').mockReturnValue(1);
    const batcher = new InvalidationBatcher(client, 100);

    batcher.add([['snapshot']]);
    batcher.add([['snapshot']]);
    vi.advanceTimersByTime(100);
    expect(invalidate).not.toHaveBeenCalled();

    fetching.mockReturnValue(0);
    vi.advanceTimersByTime(100);
    expect(invalidate).toHaveBeenCalledTimes(1);
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ['snapshot'] }, { cancelRefetch: false });
    batcher.dispose();
  });
});
