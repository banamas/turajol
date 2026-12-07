import type { AiDecisionDTO } from '@tz/shared';
import { describe, expect, it } from 'vitest';
import { canRevert, visitDecisions } from './decisions';
import { DEMO_NOW } from './fixtures';

const decision = (id: string, overrides: Partial<AiDecisionDTO>): AiDecisionDTO => ({
  id,
  at: DEMO_NOW,
  kind: 'move_later',
  status: 'applied',
  visitId: 'v',
  visitNumber: 'ТЖ-1',
  plate: '245KZA02',
  fromSlotStart: null,
  toSlotStart: null,
  reason: 'late_predicted',
  params: {},
  by: 'ai',
  ...overrides,
});

describe('решения ИИ', () => {
  const decisions = [
    decision('a', { at: DEMO_NOW - 5 }),
    decision('b', { status: 'suggested', kind: 'call' }),
    decision('c', { at: DEMO_NOW + 5, kind: 'no_show', status: 'reverted' }),
  ];

  it('разрешает отменять только применённые', () => {
    expect(decisions.map((d) => canRevert(d, 'en_route'))).toEqual([true, false, false]);
  });

  it('не предлагает «Отменить» там, где сервер откажет или ничего не сделает', () => {
    // Неявку не отменяют никогда (сервер отвечает 409).
    expect(canRevert(decision('ns', { kind: 'no_show' }), 'no_show')).toBe(false);
    expect(canRevert(decision('ns', { kind: 'no_show' }), undefined)).toBe(false);
    // Вызов — только пока машина ещё «вызвана».
    expect(canRevert(decision('call', { kind: 'call' }), 'called')).toBe(true);
    expect(canRevert(decision('call', { kind: 'call' }), 'at_gate')).toBe(false);
    // Окно не вернуть, если машина уже за КПП.
    expect(canRevert(decision('move', { kind: 'move_later' }), 'arrived')).toBe(true);
    expect(canRevert(decision('move', { kind: 'move_later' }), 'weigh_in')).toBe(false);
    // Приоритет по дефициту сырья снимается, пока рейс не завершён.
    const urgent = decision('urgent', { kind: 'priority', reason: 'material_urgent' });
    expect(canRevert(urgent, 'processing')).toBe(true);
    expect(canRevert(urgent, 'completed')).toBe(false);
    // Рейса нет в снимке — решает сервер.
    expect(canRevert(decision('move', { kind: 'move_later' }), undefined)).toBe(true);
  });

  it('карточка рейса берёт свежие статусы из снимка и добавляет новые предложения', () => {
    const fromDetail = [decision('d1', { status: 'suggested', at: DEMO_NOW - 10 }), decision('old', { at: DEMO_NOW - 100 })];
    const fromSnapshot = [
      decision('d1', { status: 'rejected', at: DEMO_NOW - 10 }),
      decision('d2', { status: 'suggested', at: DEMO_NOW }),
      decision('other', { visitId: 'w' }),
    ];
    const merged = visitDecisions('v', fromDetail, fromSnapshot);
    expect(merged.map((d) => [d.id, d.status])).toEqual([
      ['d2', 'suggested'],
      ['d1', 'rejected'],
      ['old', 'applied'],
    ]);
    expect(visitDecisions('v', undefined, fromSnapshot).map((d) => d.id)).toEqual(['d2', 'd1']);
  });
});
