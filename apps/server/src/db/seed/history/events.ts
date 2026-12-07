/**
 * Журнал визита (visit_events) для истории — та же форма, что пишут сервисы:
 *  type 'status' — смена статуса, data { from, to, … }; type 'confirmed' — водитель нажал «Еду».
 * actor — кто сделал: driver | dispatcher | ai | system | gate | scale.
 */
import { MINUTE, type Params, type VisitStatus } from '@tz/shared';
import type { ServedTimeline, VisitPlan } from './plan';
import type { VisitWeights } from './weights';

export interface EventDraft {
  at: number;
  type: 'status' | 'confirmed';
  actor: string;
  data: Params;
}

/** Весовые первого и второго взвешивания. */
export type ScalePair = readonly [string, string];

function status(
  at: number,
  actor: string,
  from: VisitStatus | null,
  to: VisitStatus,
  extra: Params = {},
): EventDraft {
  return { at, type: 'status', actor, data: { from, to, ...extra } };
}

/** Кто создал запись: сам водитель (приложение, SMS) или диспетчер (звонок, ввод вручную). */
function bookingActor(plan: VisitPlan): string {
  return plan.channel === 'app' || plan.channel === 'sms' ? 'driver' : 'dispatcher';
}

function bookingEvents(plan: VisitPlan): EventDraft[] {
  const events = [
    status(plan.bookedAt, bookingActor(plan), null, 'booked', {
      channel: plan.channel,
      slotStart: plan.slotStart,
    }),
  ];
  if (plan.confirmedAt !== null)
    events.push({ at: plan.confirmedAt, type: 'confirmed', actor: 'driver', data: {} });
  return events;
}

/** До КПП: запись → в пути → прибыл → вызван → на КПП. Машина без записи сразу появляется на КПП. */
function approachEvents(plan: VisitPlan, s: ServedTimeline): EventDraft[] {
  if (plan.arrival === 'walk_in')
    return [status(s.gateInAt, 'gate', null, 'at_gate', { channel: 'walk_in' })];
  const events = bookingEvents(plan);
  let current: VisitStatus = 'booked';
  if (s.departedAt !== null) {
    events.push(status(s.departedAt, 'driver', current, 'en_route'));
    current = 'en_route';
  }
  events.push(status(s.arrivedAt, 'system', current, 'arrived'));
  current = 'arrived';
  if (s.calledAt !== null) {
    events.push(status(s.calledAt, 'ai', current, 'called', { reason: 'gate_free' }));
    current = 'called';
  }
  events.push(status(s.gateInAt, 'gate', current, 'at_gate'));
  return events;
}

/** На территории: взвешивания, разгрузка/погрузка, при критическом расхождении — проверка. */
function onSiteEvents(s: ServedTimeline, weights: VisitWeights, scales: ScalePair): EventDraft[] {
  const events = [
    status(s.weigh1At, 'scale', 'at_gate', 'weigh_in', { kg: weights.firstKg, scaleId: scales[0] }),
    status(s.processingAt, 'scale', 'weigh_in', 'processing'),
    status(s.weigh2At, 'scale', 'processing', 'weigh_out', {
      kg: weights.secondKg,
      scaleId: scales[1],
      netKg: weights.netKg,
      verdict: weights.verdict,
    }),
  ];
  if (weights.verdict === 'critical') {
    events.push(status(s.weigh2At + 30_000, 'scale', 'weigh_out', 'hold', { reason: 'weight_discrepancy' }));
    events.push(status(s.gateOutAt - MINUTE, 'dispatcher', 'hold', 'completed', { resolution: 'reweighed' }));
  } else {
    events.push(status(s.gateOutAt, 'gate', 'weigh_out', 'completed'));
  }
  return events;
}

export function buildEventDrafts(
  plan: VisitPlan,
  weights: VisitWeights | undefined,
  scales: ScalePair,
): EventDraft[] {
  if (plan.cancelledAt !== null) {
    return [
      ...bookingEvents(plan),
      status(plan.cancelledAt, 'driver', 'booked', 'cancelled', { reason: 'driver' }),
    ];
  }
  if (plan.noShowAt !== null) {
    return [...bookingEvents(plan), status(plan.noShowAt, 'ai', 'booked', 'no_show', { reason: 'no_show' })];
  }
  if (!plan.served || !weights) throw new Error('History events: served visit without timeline or weights');
  return [...approachEvents(plan, plan.served), ...onSiteEvents(plan.served, weights, scales)];
}
