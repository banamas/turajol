/**
 * Тревоги диспетчеру. Одна открытая тревога на «тип + объект» (ключ дедупликации):
 * повторное срабатывание обновляет параметры и при необходимости повышает важность,
 * но не плодит одинаковые строки в ленте.
 */
import type { AlertDTO, AlertSeverity, AlertStatus, AlertType, Params } from '@tz/shared';
import { notFound } from '../core/errors';
import { toAlertDTO } from '../db/mappers';
import { alertsRepo } from '../db/repos';
import type { AlertRow } from '../db/types';
import { decisionBy, type Actor, type ServiceContext } from './context';

export interface RaiseAlertInput {
  type: AlertType;
  severity: AlertSeverity;
  params: Params;
  visitId?: string | null;
  plate?: string | null;
  materialId?: string | null;
  supplierId?: string | null;
  /** По умолчанию — тип + первый заданный объект (визит, материал, поставщик, номер). */
  dedupeKey?: string;
}

const SEVERITY_RANK: Readonly<Record<AlertSeverity, number>> = { info: 0, warning: 1, critical: 2 };

export function alertKey(type: AlertType, subject: string): string {
  return `${type}:${subject}`;
}

export class AlertService {
  constructor(private readonly ctx: ServiceContext) {}

  raise(input: RaiseAlertInput): AlertDTO {
    const key =
      input.dedupeKey ??
      alertKey(input.type, input.visitId ?? input.materialId ?? input.supplierId ?? input.plate ?? '');
    return this.ctx.uow.run(() => {
      const open = alertsRepo.findOpenByDedupeKey(this.ctx.db, key);
      if (open) return toAlertDTO(this.refresh(open, input));
      const row = alertsRepo.insert(this.ctx.db, {
        at: this.ctx.clock.now(),
        type: input.type,
        severity: input.severity,
        status: 'open',
        visitId: input.visitId ?? null,
        plate: input.plate ?? null,
        materialId: input.materialId ?? null,
        supplierId: input.supplierId ?? null,
        params: input.params,
        dedupeKey: key,
        ackBy: null,
        ackAt: null,
        resolvedAt: null,
      });
      this.publish(row);
      return toAlertDTO(row);
    });
  }

  /** Есть ли нерешённая тревога с ключом (чтобы не спрашивать водителя повторно и т.п.). */
  isOpen(dedupeKey: string): boolean {
    return alertsRepo.findOpenByDedupeKey(this.ctx.db, dedupeKey) !== null;
  }

  list(status: AlertStatus | 'all' = 'open'): AlertDTO[] {
    const statuses: readonly AlertStatus[] | undefined =
      status === 'all' ? undefined : status === 'open' ? ['open', 'ack'] : [status];
    return alertsRepo.list(this.ctx.db, { statuses, limit: 200 }).map(toAlertDTO);
  }

  listForVisit(visitId: string): AlertDTO[] {
    return alertsRepo.list(this.ctx.db, { visitId }).map(toAlertDTO);
  }

  ack(id: string, actor: Actor): AlertDTO {
    return this.ctx.uow.run(() => {
      const row = this.require(id);
      if (row.status !== 'open') return toAlertDTO(row);
      const updated = alertsRepo.update(this.ctx.db, id, {
        status: 'ack',
        ackBy: decisionBy(actor),
        ackAt: this.ctx.clock.now(),
      });
      this.publish(updated);
      return toAlertDTO(updated);
    });
  }

  resolve(id: string, actor: Actor): AlertDTO {
    return this.ctx.uow.run(() => {
      const row = this.require(id);
      if (row.status === 'resolved') return toAlertDTO(row);
      const now = this.ctx.clock.now();
      const updated = alertsRepo.update(this.ctx.db, id, {
        status: 'resolved',
        resolvedAt: now,
        ackBy: row.ackBy ?? decisionBy(actor),
        ackAt: row.ackAt ?? now,
      });
      this.publish(updated);
      return toAlertDTO(updated);
    });
  }

  /** Причина тревоги исчезла сама (машина приехала, склад пополнен). */
  resolveByKey(dedupeKey: string): void {
    this.ctx.uow.run(() => {
      const open = alertsRepo.findOpenByDedupeKey(this.ctx.db, dedupeKey);
      if (!open) return;
      const updated = alertsRepo.update(this.ctx.db, open.id, { status: 'resolved', resolvedAt: this.ctx.clock.now() });
      this.publish(updated);
    });
  }

  /** Закрыть нерешённые тревоги типа type по визиту (причина ушла вместе с машиной). */
  resolveForVisit(type: AlertType, visitId: string): void {
    this.ctx.uow.run(() => {
      const now = this.ctx.clock.now();
      for (const open of alertsRepo.list(this.ctx.db, { visitId, statuses: ['open', 'ack'] })) {
        if (open.type !== type) continue;
        this.publish(alertsRepo.update(this.ctx.db, open.id, { status: 'resolved', resolvedAt: now }));
      }
    });
  }

  /**
   * Закрыть все нерешённые тревоги, ключ которых начинается с prefix: после перезапуска сервер не
   * помнит, по какой машине была тревога, а причина могла уйти, пока он стоял.
   */
  resolveByKeyPrefix(prefix: string): void {
    this.ctx.uow.run(() => {
      const now = this.ctx.clock.now();
      for (const open of alertsRepo.listOpenByDedupePrefix(this.ctx.db, prefix)) {
        this.publish(alertsRepo.update(this.ctx.db, open.id, { status: 'resolved', resolvedAt: now }));
      }
    });
  }

  private refresh(open: AlertRow, input: RaiseAlertInput): AlertRow {
    const escalate = SEVERITY_RANK[input.severity] > SEVERITY_RANK[open.severity];
    if (!escalate && sameParams(open.params, input.params)) return open;
    const updated = alertsRepo.update(this.ctx.db, open.id, {
      params: input.params,
      severity: escalate ? input.severity : open.severity,
      // Важность выросла — тревога снова требует внимания.
      status: escalate ? 'open' : open.status,
    });
    this.publish(updated);
    return updated;
  }

  private require(id: string): AlertRow {
    const row = alertsRepo.getById(this.ctx.db, id);
    if (!row) throw notFound('alert', id);
    return row;
  }

  /** Публикуем состояние после коммита (перечитываем строку): несколько правок за транзакцию — одно событие. */
  private publish(row: AlertRow): void {
    this.ctx.uow.afterCommit(() => {
      const fresh = alertsRepo.getById(this.ctx.db, row.id);
      if (fresh) this.ctx.bus.publish('alert', toAlertDTO(fresh));
    }, `alert:${row.id}`);
  }
}

function sameParams(a: Params, b: Params): boolean {
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
  for (const k of keys) if (a[k] !== b[k]) return false;
  return true;
}
