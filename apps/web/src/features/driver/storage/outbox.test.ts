import { afterEach, describe, expect, it } from 'vitest';
import { outboxActions, outboxStore } from './outbox';

describe('очередь без связи', () => {
  afterEach(() => outboxActions.clear());

  it('хранит время нажатия по часам завода — его отправим как clientAt', () => {
    outboxActions.enqueue({ kind: 'depart', visitId: 'vis_1' }, 1_000);
    expect(outboxStore.getState()[0]?.clientAt).toBe(1_000);
  });

  it('повторное нажатие заменяет ответ, но время остаётся первым: предупредил ещё тогда', () => {
    outboxActions.enqueue({ kind: 'delay', visitId: 'vis_1', minutes: 30 }, 1_000);
    outboxActions.enqueue({ kind: 'delay', visitId: 'vis_1', minutes: 60 }, 5_000);
    const entries = outboxStore.getState();
    expect(entries).toHaveLength(1);
    expect(entries[0]?.action).toEqual({ kind: 'delay', visitId: 'vis_1', minutes: 60 });
    expect(entries[0]?.clientAt).toBe(1_000);
  });

  it('часы завода неизвестны — времени нет, сервер возьмёт момент получения', () => {
    outboxActions.enqueue({ kind: 'breakdown', visitId: 'vis_1' });
    expect(outboxStore.getState()[0]?.clientAt).toBeUndefined();
  });
});
