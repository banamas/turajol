/**
 * Применение изменений плана к визитам — одинаково для ИИ (режим apply), диспетчера
 * (утвердил предложение) и водителя (принял «заехать раньше»). Семантика — по шапке domain/replan.
 * Каждое применение: запись журнала визита, объяснение водителю (уведомление с причиной).
 */
import type { AiDecisionKind, Params, ReasonCode } from '@tz/shared';
import { MINUTE, isPreGateStatus } from '@tz/shared';
import { AppError, conflict } from '../core/errors';
import { visitNumber } from '../core/ids';
import { driversRepo, waybillsRepo } from '../db/repos';
import { GATE_ID } from '../db/seed/world';
import type { AiDecisionRow, VisitRow } from '../db/types';
import type { FairnessParams } from '../domain/params';
import { alertKey, type AlertService } from './alerts';
import { humanWindowMs, type Actor, type ServiceContext } from './context';
import type { DecisionLog } from './decisions';
import type { NotificationService } from './notifications';
import type { SettingsService } from './settings';
import type { VisitFields, VisitStore } from './visit-store';

export interface PlanChangeInput {
  readonly kind: AiDecisionKind;
  readonly visitId: string;
  readonly fromSlotStart: number | null;
  readonly toSlotStart: number | null;
  readonly reason: ReasonCode;
  readonly params: Params;
}

/** Приоритет визита для сортировок и экрана диспетчера: честность и дефицит сырья (π без ожидания). */
export function priorityScore(reasons: readonly ReasonCode[], f: FairnessParams): number {
  const honest = reasons.includes('early_report') || reasons.includes('breakdown');
  return (honest ? f.piEarlyReport : 0) + (reasons.includes('material_urgent') ? f.piUrgency : 0);
}

/** Действие самого водителя (живого или машины симулятора) — объяснять ему его же выбор не нужно. */
function actsAsDriver(actor: Actor): boolean {
  return actor.kind === 'driver' || actor.kind === 'sim';
}

function withReason(reasons: readonly ReasonCode[], reason: ReasonCode): ReasonCode[] {
  return reasons.includes(reason) ? [...reasons] : [...reasons, reason];
}

export class PlanActions {
  constructor(
    private readonly ctx: ServiceContext,
    private readonly settings: SettingsService,
    private readonly visits: VisitStore,
    private readonly notifications: NotificationService,
    private readonly alerts: AlertService,
    private readonly decisions: DecisionLog,
  ) {}

  apply(change: PlanChangeInput, decisionId: string, actor: Actor): VisitRow {
    return this.ctx.uow.run(() => {
      const visit = this.visits.get(change.visitId);
      switch (change.kind) {
        case 'move_later':
          return this.moveLater(visit, change, decisionId, actor);
        case 'release':
          return this.release(visit, change, decisionId, actor);
        case 'offer_earlier':
          return this.reslot(visit, change, decisionId, actor);
        case 'priority':
          return change.reason === 'breakdown_resolved'
            ? this.reslot(visit, change, decisionId, actor)
            : this.addPriority(visit, change.reason, decisionId, actor);
        case 'call':
          return this.call(visit.id, change.reason, actor, decisionId);
        case 'no_show':
          return this.noShow(visit, decisionId, actor);
      }
    });
  }

  /** Вызов на КПП: водителю — «Проезжайте к КПП», ждём callExpiryMin. */
  call(visitId: string, reason: ReasonCode, actor: Actor, decisionId: string | null): VisitRow {
    return this.ctx.uow.run(() => {
      const visit = this.visits.get(visitId);
      const now = this.ctx.clock.now();
      const row = this.visits.transition(
        visitId,
        'called',
        { calledAt: now, callCount: visit.callCount + 1 },
        { actor, cause: 'call', data: { reason, decisionId } },
      );
      // Вызов важнее «заехать раньше»: открытое предложение снимаем, иначе на телефоне рядом
      // с «Проезжайте к КПП» висело бы «Можно раньше» до самого конца рейса.
      this.closeOffers(visit);
      this.notifications.notify(visit.driverId, visitId, 'called', {
        gateId: GATE_ID,
        expiresAt: now + humanWindowMs(this.ctx, this.settings.get().callExpiryMin * MINUTE, !visit.simulated),
        reason,
      });
      return row;
    });
  }

  /**
   * Машина ушла со стоянки (вызов, КПП, отмена, неявка) — «заехать раньше» для неё потеряло смысл:
   * предложение водителю и подсказка диспетчеру истекают, уведомление о предложении — прочитано
   * (без нового уведомления «предложение истекло»: водитель уже занят вызовом или рейсом).
   */
  closeOffers(visit: Pick<VisitRow, 'id' | 'driverId'>): void {
    this.ctx.uow.run(() => {
      const open = this.decisions.openFor(visit.id).filter((d) => d.kind === 'offer_earlier');
      if (open.length === 0) return;
      for (const d of open) this.decisions.setStatus(d.id, 'expired');
      this.notifications.markDecisionsRead(visit.driverId, 'offer_earlier', open.map((d) => d.id));
    });
  }

  /** Вызов истёк — таймер, а не решение: визит снова ждёт на стоянке, диспетчер видит тревогу. */
  expireCall(visitId: string, actor: Actor): VisitRow {
    return this.ctx.uow.run(() => {
      const visit = this.visits.get(visitId);
      const row = this.visits.transition(visitId, 'arrived', {}, { actor, cause: 'call_expired', data: { calledAt: visit.calledAt } });
      this.alerts.raise({
        type: 'call_expired',
        severity: 'warning',
        visitId,
        plate: visit.plate,
        params: { calledAt: visit.calledAt, callCount: visit.callCount },
      });
      this.notifications.notify(visit.driverId, visitId, 'call_reminder', { calledAt: visit.calledAt, expired: true });
      return row;
    });
  }

  /** Отмена применённого решения диспетчером: окно возвращается, водитель получает новое время. */
  revert(decision: AiDecisionRow, actor: Actor): VisitRow {
    return this.ctx.uow.run(() => {
      const visit = this.visits.get(decision.visitId);
      const change = { actor, cause: 'decision.revert', data: { decisionId: decision.id } };
      switch (decision.kind) {
        case 'no_show':
          throw conflict('A no-show cannot be reverted: create a new booking instead', { decisionId: decision.id });
        case 'call':
          return visit.status === 'called' ? this.visits.transition(visit.id, 'arrived', {}, change) : visit;
        case 'priority':
          if (decision.reason === 'material_urgent') {
            const reasons = visit.priorityReasons.filter((r) => r !== 'material_urgent');
            return this.visits.update(
              visit.id,
              { priorityReasons: reasons, priority: priorityScore(reasons, this.ctx.params.fairness) },
              change,
              'priority_reverted',
            );
          }
          return this.restoreSlot(visit, decision, change);
        case 'move_later':
        case 'offer_earlier':
        case 'release':
          return this.restoreSlot(visit, decision, change);
      }
    });
  }

  private moveLater(visit: VisitRow, change: PlanChangeInput, decisionId: string, actor: Actor): VisitRow {
    this.assertSlotUnchanged(visit, change);
    const to = change.toSlotStart;
    const reasons = visit.earlyReport ? withReason(visit.priorityReasons, 'early_report') : visit.priorityReasons;
    const row = this.visits.update(
      visit.id,
      {
        ...this.slotFields(to),
        standby: to === null,
        // Опоздание считалось от старого окна; новое окно его уже учитывает — иначе планировщик
        // переносил бы машину снова на каждом шаге. Приоритет «предупредил заранее» сохраняется (earlyReport).
        delayReportedMin: null,
        autoMoves: actor.kind === 'ai' ? visit.autoMoves + 1 : visit.autoMoves,
        priorityReasons: reasons,
        priority: priorityScore(reasons, this.ctx.params.fairness),
        // Новое окно — новая точка отсчёта для гистерезиса опоздания.
        etaState: visit.etaState ? { ...visit.etaState, lateStreak: 0 } : null,
      },
      { actor, cause: 'planner.move_later', data: { decisionId, from: visit.slotStart, to, reason: change.reason } },
      'moved',
    );
    this.alerts.resolveByKey(alertKey('late_risk', visit.id));
    this.notifications.notify(visit.driverId, visit.id, 'moved_later', {
      decisionId,
      fromSlotStart: visit.slotStart,
      toSlotStart: to,
      reason: change.reason,
      etaAt: visit.etaAt,
      pLate: visit.etaPLate,
      earlyReport: visit.earlyReport,
    });
    return row;
  }

  private release(visit: VisitRow, change: PlanChangeInput, decisionId: string, actor: Actor): VisitRow {
    this.assertSlotUnchanged(visit, change);
    const standby = change.reason === 'standby';
    const reasons = change.reason === 'breakdown' ? withReason(visit.priorityReasons, 'breakdown') : visit.priorityReasons;
    const row = this.visits.update(
      visit.id,
      {
        ...this.slotFields(null),
        standby: standby || visit.standby,
        priorityReasons: reasons,
        priority: priorityScore(reasons, this.ctx.params.fairness),
      },
      { actor, cause: 'planner.release', data: { decisionId, from: visit.slotStart, reason: change.reason } },
      'released',
    );
    if (standby) {
      this.notifications.notify(visit.driverId, visit.id, 'moved_later', {
        decisionId,
        fromSlotStart: visit.slotStart,
        toSlotStart: null,
        reason: 'standby',
        etaAt: visit.etaAt,
        pLate: visit.etaPLate,
        earlyReport: visit.earlyReport,
      });
    }
    return row;
  }

  /**
   * Новое окно: раньше (просвет, принятое предложение) или после ремонта (с приоритетом).
   * Водителю сообщаем новое время, если окно поменял не он сам (принял предложение — уже знает).
   */
  private reslot(visit: VisitRow, change: PlanChangeInput, decisionId: string, actor: Actor): VisitRow {
    this.assertSlotUnchanged(visit, change);
    if (change.toSlotStart === null) throw new AppError('internal', 'Reslot without a target window');
    const row = this.visits.update(
      visit.id,
      { ...this.slotFields(change.toSlotStart), standby: false },
      {
        actor,
        cause: `planner.${change.kind}`,
        data: { decisionId, from: visit.slotStart, to: change.toSlotStart, reason: change.reason },
      },
      'moved',
    );
    if (!actsAsDriver(actor)) this.notifyNewWindow(row);
    return row;
  }

  private addPriority(visit: VisitRow, reason: ReasonCode, decisionId: string, actor: Actor): VisitRow {
    const reasons = withReason(visit.priorityReasons, reason);
    return this.visits.update(
      visit.id,
      { priorityReasons: reasons, priority: priorityScore(reasons, this.ctx.params.fairness) },
      { actor, cause: 'planner.priority', data: { decisionId, reason } },
      'priority',
    );
  }

  private noShow(visit: VisitRow, decisionId: string, actor: Actor): VisitRow {
    // Окно не обнуляем: неявка считается в показателях по своему окну.
    const row = this.visits.transition(visit.id, 'no_show', {}, { actor, cause: 'planner.no_show', data: { decisionId } });
    const driver = driversRepo.getById(this.ctx.db, visit.driverId);
    if (driver) driversRepo.update(this.ctx.db, driver.id, { noShows30d: driver.noShows30d + 1, streak: 0 });
    if (visit.waybillId) waybillsRepo.update(this.ctx.db, visit.waybillId, { visitId: null, status: 'issued' });
    this.alerts.raise({
      type: 'no_show',
      severity: 'info',
      visitId: visit.id,
      plate: visit.plate,
      materialId: visit.materialId,
      params: { slotStart: visit.slotStart, slotEnd: visit.slotEnd },
    });
    this.notifications.notify(visit.driverId, visit.id, 'no_show', { slotStart: visit.slotStart });
    return row;
  }

  private restoreSlot(
    visit: VisitRow,
    decision: AiDecisionRow,
    change: { actor: Actor; cause: string; data: Params },
  ): VisitRow {
    if (!isPreGateStatus(visit.status)) {
      throw conflict('The truck has already passed the gate', { decisionId: decision.id, status: visit.status });
    }
    const from = decision.fromSlotStart;
    const row = this.visits.update(
      visit.id,
      { ...this.slotFields(from), standby: from === null ? visit.standby : false },
      change,
      'moved',
    );
    if (from !== null) this.notifyNewWindow(row);
    return row;
  }

  private notifyNewWindow(row: VisitRow): void {
    if (row.slotStart === null || row.slotEnd === null) return;
    this.notifications.notify(row.driverId, row.id, 'booked', {
      number: visitNumber(row.seq),
      slotStart: row.slotStart,
      slotEnd: row.slotEnd,
      passCode: row.passCode,
    });
  }

  /** Предложение устарело, если окно визита уже поменяли (другое решение, сам водитель). */
  private assertSlotUnchanged(visit: VisitRow, change: PlanChangeInput): void {
    if (!isPreGateStatus(visit.status) || visit.slotStart !== change.fromSlotStart) {
      throw conflict('Decision is stale: the visit has changed since it was proposed', {
        visitId: visit.id,
        status: visit.status,
        slotStart: visit.slotStart,
        expected: change.fromSlotStart,
      });
    }
  }

  private slotFields(start: number | null): VisitFields {
    if (start === null) return { slotStart: null, slotEnd: null };
    return { slotStart: start, slotEnd: start + this.settings.get().slotMinutes * MINUTE };
  }
}
