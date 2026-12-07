import { HOUR, type AiDecisionDTO } from '@tz/shared';
import { describe, expect, it } from 'vitest';
import { delayOutcome } from './delayOutcome';
import { makeVisit, T0 } from './fixtures';

const SLOT = T0 + 2 * HOUR;
const LATER = SLOT + HOUR;

function decision(overrides: Partial<AiDecisionDTO>): AiDecisionDTO {
  return {
    id: 'dec_1',
    at: T0,
    kind: 'move_later',
    status: 'applied',
    visitId: 'vis_1',
    visitNumber: 'ТЖ-0142',
    plate: '347KTX02',
    fromSlotStart: SLOT,
    toSlotStart: LATER,
    reason: 'early_report',
    params: {},
    by: 'ai',
    ...overrides,
  };
}

describe('delayOutcome', () => {
  it('принятый перенос — новое окно с причиной', () => {
    const after = makeVisit({ slotStart: LATER });
    expect(delayOutcome(SLOT, after, decision({}))).toEqual({
      kind: 'moved',
      slotStart: LATER,
      reason: 'early_report',
    });
  });

  it('предложенный перенос ждёт диспетчера — окно прежнее, а не «Новое окно»', () => {
    const after = makeVisit({ slotStart: SLOT });
    expect(delayOutcome(SLOT, after, decision({ status: 'suggested' }))).toEqual({
      kind: 'awaiting',
      slotStart: SLOT,
    });
  });

  it('предложенный режим ожидания — тоже ждёт диспетчера, окно за водителем', () => {
    const after = makeVisit({ slotStart: SLOT });
    expect(delayOutcome(SLOT, after, decision({ status: 'suggested', toSlotStart: null })).kind).toBe(
      'awaiting',
    );
  });

  it('без решения — окно остаётся', () => {
    expect(delayOutcome(SLOT, makeVisit({ slotStart: SLOT }), null)).toEqual({
      kind: 'kept',
      slotStart: SLOT,
    });
  });

  it('свободных окон нет — режим ожидания', () => {
    const after = makeVisit({ slotStart: null, slotEnd: null, standby: true });
    expect(delayOutcome(SLOT, after, decision({ kind: 'release', toSlotStart: null })).kind).toBe('standby');
  });
});
