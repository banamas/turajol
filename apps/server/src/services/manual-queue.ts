/**
 * Ручной порядок очереди на въезд: диспетчер ставит машины «первой», «выше», «ниже».
 * Хранится в kv (без миграций), читается на каждом расчёте очереди — поэтому с кешем в памяти.
 * Закреплённые машины всегда идут верхним блоком среди ждущих на стоянке, остальных ведёт ИИ.
 */
import type { QueueMove } from '@tz/shared';
import * as kvRepo from '../db/repos/kv';
import type { ServiceContext } from './context';

export class ManualQueue {
  private cached: readonly string[] | null = null;

  constructor(private readonly ctx: ServiceContext) {
    ctx.bus.on('demo.reset', () => {
      this.cached = null;
    });
  }

  ids(): readonly string[] {
    if (this.cached === null) {
      const stored = kvRepo.get(this.ctx.db, kvRepo.KV_KEYS.queueManual);
      this.cached = Array.isArray(stored) ? stored.filter((id): id is string => typeof id === 'string') : [];
    }
    return this.cached;
  }

  set(ids: readonly string[]): void {
    const next = [...new Set(ids)];
    if (next.length === 0) kvRepo.remove(this.ctx.db, kvRepo.KV_KEYS.queueManual);
    else kvRepo.set(this.ctx.db, kvRepo.KV_KEYS.queueManual, next);
    this.cached = next;
  }
}

/**
 * Новый ручной порядок после действия диспетчера.
 * `order` — ждущие на стоянке в текущем порядке очереди (закреплённые уже наверху);
 * `pinned` — кто из них закреплён сейчас. Чтобы показанный порядок не «уплыл» на следующем
 * пересчёте, закрепляем всё до нового места машины включительно; ниже очередь ведёт ИИ.
 * null — двигать некуда (уже первая или последняя).
 */
export function applyQueueMove(
  order: readonly string[],
  pinned: ReadonlySet<string>,
  id: string,
  move: QueueMove,
): string[] | null {
  const from = order.indexOf(id);
  if (from < 0) return null;
  if (move === 'auto') return pinned.has(id) ? order.filter((x) => pinned.has(x) && x !== id) : null;
  const to = move === 'top' ? 0 : move === 'up' ? from - 1 : from + 1;
  if (to < 0 || to >= order.length) return null;
  // Уже первая, но место выбрал ИИ: «Первой» закрепляет его за машиной.
  if (to === from) return pinned.has(id) ? null : [...order.filter((x) => pinned.has(x)), id];
  const next = [...order];
  next.splice(from, 1);
  next.splice(to, 0, id);
  const keep = new Set([...pinned, ...next.slice(0, to + 1)]);
  return next.filter((x) => keep.has(x));
}
