import type { AiDecisionDTO } from '@tz/shared';
import { describe, expect, it } from 'vitest';
import { pickDecisionTemplate, type DecisionParamName } from './decisionTemplate';

type Shape = Pick<AiDecisionDTO, 'kind' | 'reason' | 'status' | 'fromSlotStart' | 'toSlotStart'>;

const decision = (overrides: Partial<Shape>): Shape => ({
  kind: 'move_later',
  reason: 'late_predicted',
  status: 'applied',
  fromSlotStart: 1,
  toSlotStart: 2,
  ...overrides,
});

const has =
  (...names: DecisionParamName[]) =>
  (name: DecisionParamName) =>
    names.includes(name);

describe('объяснение решения ИИ', () => {
  it('перенос по прогнозу: «Перенёс … с … на …: по пробкам … Место сохранено»', () => {
    expect(pickDecisionTemplate(decision({}), has('plate', 'from', 'to', 'eta', 'risk'))).toEqual({
      form: 'done',
      action: 'move_later',
      because: 'late_predicted',
      guarantee: 'place_kept',
    });
  });

  it('без параметров прогноза берёт простой вариант, а не «{eta}»', () => {
    expect(pickDecisionTemplate(decision({}), has('plate')).because).toBe('late_predicted_plain');
    expect(pickDecisionTemplate(decision({}), has('eta')).because).toBe('late_predicted_eta');
  });

  it('предложение диспетчеру — в форме «Перенести …»', () => {
    expect(pickDecisionTemplate(decision({ status: 'suggested' }), has()).form).toBe('propose');
    expect(pickDecisionTemplate(decision({ status: 'rejected' }), has()).form).toBe('propose');
    expect(pickDecisionTemplate(decision({ status: 'reverted' }), has()).form).toBe('done');
  });

  it('честно предупредивший сохраняет приоритет (F2)', () => {
    expect(pickDecisionTemplate(decision({ reason: 'early_report' }), has('delay')).guarantee).toBe('priority_kept');
  });

  it('нет свободного окна — перевод в «свободные окна»', () => {
    expect(pickDecisionTemplate(decision({ toSlotStart: null }), has()).action).toBe('move_later_standby');
  });

  it('приоритет по дефициту не меняет окно, после поломки — даёт новое', () => {
    const urgent = pickDecisionTemplate(decision({ kind: 'priority', reason: 'material_urgent', fromSlotStart: 5, toSlotStart: 5 }), has('material', 'hours'));
    expect(urgent).toMatchObject({ action: 'priority', because: 'material_urgent_hours', guarantee: 'no_one_later' });
    const resumed = pickDecisionTemplate(decision({ kind: 'priority', reason: 'breakdown_resolved', fromSlotStart: null, toSlotStart: 9 }), has());
    expect(resumed).toMatchObject({ action: 'priority_slot', guarantee: 'breakdown_resumed' });
  });

  it('заполнение окна со стоянки и предложение тем, кто в пути', () => {
    const fill = pickDecisionTemplate(decision({ kind: 'offer_earlier', reason: 'standby', fromSlotStart: null }), has('late'));
    expect(fill).toMatchObject({ action: 'offer_earlier_fill', because: 'standby_late', guarantee: 'no_one_later' });
    const remote = pickDecisionTemplate(decision({ kind: 'offer_earlier', reason: 'slot_freed', status: 'offered' }), has('eta'));
    expect(remote).toMatchObject({ form: 'done', action: 'offer_earlier', because: 'slot_freed_eta', guarantee: 'driver_decides' });
  });

  it('истёкший вызов и ручное решение', () => {
    expect(pickDecisionTemplate(decision({ kind: 'call', reason: 'call_expired' }), has())).toMatchObject({
      action: 'call_expired',
      guarantee: 'call_next',
    });
    expect(pickDecisionTemplate(decision({ reason: 'manual' }), has()).guarantee).toBeNull();
  });
});

