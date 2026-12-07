/**
 * Журнал решений ИИ и диспетчера (ai_decisions): запись, смена статуса, публикация в SSE.
 * Каждое изменение плана, которое видит водитель, имеет здесь строку с причиной — «объяснимый ИИ»
 * и отмена в один клик.
 */
import type { AiDecisionDTO, AiDecisionKind, AiDecisionStatus, Params, ReasonCode } from '@tz/shared';
import { notFound } from '../core/errors';
import { loadAiDecisionDTOs } from '../db/mappers';
import { aiDecisionsRepo } from '../db/repos';
import type { AiDecisionRow } from '../db/types';
import type { ServiceContext } from './context';

export interface NewDecision {
  kind: AiDecisionKind;
  status: AiDecisionStatus;
  visitId: string;
  fromSlotStart: number | null;
  toSlotStart: number | null;
  reason: ReasonCode;
  params: Params;
  by: string;
  expiresAt?: number | null;
}

/** Статусы, в которых решение ещё ждёт ответа (диспетчера или водителя). */
export const OPEN_DECISION_STATUSES: readonly AiDecisionStatus[] = ['suggested', 'offered'];

export class DecisionLog {
  constructor(private readonly ctx: ServiceContext) {}

  record(input: NewDecision): AiDecisionRow {
    return this.ctx.uow.run(() => {
      const now = this.ctx.clock.now();
      const closed = !OPEN_DECISION_STATUSES.includes(input.status);
      const row = aiDecisionsRepo.insert(this.ctx.db, {
        ...input,
        at: now,
        expiresAt: input.expiresAt ?? null,
        resolvedAt: closed ? now : null,
      });
      this.publish(row.id);
      return row;
    });
  }

  setStatus(id: string, status: AiDecisionStatus, by?: string): AiDecisionRow {
    return this.ctx.uow.run(() => {
      const closed = !OPEN_DECISION_STATUSES.includes(status);
      const row = aiDecisionsRepo.update(this.ctx.db, id, {
        status,
        resolvedAt: closed ? this.ctx.clock.now() : null,
        ...(by === undefined ? {} : { by }),
      });
      this.publish(id);
      return row;
    });
  }

  /** Утверждённое предложение ушло водителю: решение ждёт его ответа до expiresAt. */
  markOffered(id: string, expiresAt: number, by: string): AiDecisionRow {
    return this.ctx.uow.run(() => {
      const row = aiDecisionsRepo.update(this.ctx.db, id, { status: 'offered', expiresAt, resolvedAt: null, by });
      this.publish(id);
      return row;
    });
  }

  get(id: string): AiDecisionRow {
    const row = aiDecisionsRepo.getById(this.ctx.db, id);
    if (!row) throw notFound('ai decision', id);
    return row;
  }

  dto(row: AiDecisionRow): AiDecisionDTO {
    return loadAiDecisionDTOs(this.ctx.db, [row])[0]!;
  }

  /** Последние решения (новые сверху). */
  list(opts: Parameters<typeof aiDecisionsRepo.list>[1] = {}): AiDecisionDTO[] {
    return loadAiDecisionDTOs(this.ctx.db, aiDecisionsRepo.list(this.ctx.db, { limit: 100, ...opts }));
  }

  openFor(visitId: string): AiDecisionRow[] {
    return aiDecisionsRepo.list(this.ctx.db, { visitId, statuses: OPEN_DECISION_STATUSES });
  }

  private publish(id: string): void {
    this.ctx.uow.afterCommit(() => {
      const row = aiDecisionsRepo.getById(this.ctx.db, id);
      if (row) this.ctx.bus.publish('ai_decision', this.dto(row));
    }, `decision:${id}`);
  }
}
