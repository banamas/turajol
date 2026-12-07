/**
 * Очередь действий без связи («исходящие»). Водитель нажал «Опаздываю» на участке без сети —
 * нажатие не теряется: оно ждёт в localStorage и уходит само, как только появится связь.
 *
 * В очередь ставим только простые сигналы о себе (выехал, опаздываю, поломка, еду…).
 * Запись на окно и ответы на предложения в очередь не ставим: без свежих данных они бессмысленны.
 */
import { z } from 'zod';
import { createPersistentStore, useStoreValue } from './persistentStore';

const StopCheckAnswer = z.enum(['driving', 'breakdown', 'resting']);
export type StopCheckAnswer = z.infer<typeof StopCheckAnswer>;

export const QueuedAction = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('depart'), visitId: z.string() }),
  z.object({ kind: z.literal('delay'), visitId: z.string(), minutes: z.number().int().nullable() }),
  z.object({ kind: z.literal('breakdown'), visitId: z.string() }),
  z.object({ kind: z.literal('resume'), visitId: z.string() }),
  z.object({ kind: z.literal('ackCall'), visitId: z.string() }),
  z.object({ kind: z.literal('confirm'), visitId: z.string() }),
  z.object({ kind: z.literal('stopCheck'), visitId: z.string(), answer: StopCheckAnswer }),
]);
export type QueuedAction = z.infer<typeof QueuedAction>;

const OutboxEntry = z.object({
  id: z.string(),
  action: QueuedAction,
  /** Реальное время нажатия. */
  queuedAt: z.number(),
  /**
   * Время нажатия по часам завода — уходит на сервер как clientAt: «предупредил заранее» и время
   * выезда считаются по нажатию, а не по моменту, когда появилась связь. Нет — часы завода были
   * неизвестны (или запись из старой версии), тогда сервер возьмёт время получения.
   */
  clientAt: z.number().optional(),
});
export type OutboxEntry = z.infer<typeof OutboxEntry>;

const OutboxSchema = z.array(OutboxEntry);

export const outboxStore = createPersistentStore<OutboxEntry[]>('tz.driver.outbox', OutboxSchema, []);

let sequence = 0;

function newId(): string {
  sequence += 1;
  return `${Date.now().toString(36)}-${sequence}`;
}

export const outboxActions = {
  /**
   * Повторное нажатие того же действия по тому же рейсу заменяет прежнее: важен последний ответ водителя.
   * Но время нажатия остаётся первым: водитель предупредил (или выехал) уже тогда.
   */
  enqueue(action: QueuedAction, clientAt?: number): void {
    outboxStore.setState((entries) => {
      const same = (entry: OutboxEntry) =>
        entry.action.kind === action.kind && entry.action.visitId === action.visitId;
      const earlierAt = entries.find(same)?.clientAt;
      return [
        ...entries.filter((entry) => !same(entry)),
        { id: newId(), action, queuedAt: Date.now(), clientAt: earlierAt ?? clientAt },
      ];
    });
  },
  remove(id: string): void {
    outboxStore.setState((entries) =>
      entries.some((e) => e.id === id) ? entries.filter((e) => e.id !== id) : entries,
    );
  },
  clear(): void {
    outboxStore.reset();
  },
};

export function useOutbox(): readonly OutboxEntry[] {
  return useStoreValue(outboxStore, (entries) => entries);
}
