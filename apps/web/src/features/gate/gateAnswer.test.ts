import type { PlateReadDTO, VisitDTO } from '@tz/shared';
import { describe, expect, it } from 'vitest';
import { FRESH_READ_REAL_MS, gateAnswer, groupExpected, SOON_HORIZON_MS, visitLine } from './gateAnswer';
import { needsOperator, readOutcome } from './readMeta';

const NOW = 1_000_000_000;

function read(patch: Partial<PlateReadDTO> = {}): PlateReadDTO {
  return {
    id: 'r1',
    at: NOW,
    cameraId: 'cam1',
    gateId: 'gate1',
    plate: '072RK09',
    raw: '072RK09',
    confidence: 0.94,
    matchedVisitId: 'v1',
    matchedPlate: '072RK09',
    distance: 0,
    decision: 'auto_open',
    reason: 'match',
    latencyMs: 800,
    snapshot: null,
    ...patch,
  };
}

function visit(patch: Partial<VisitDTO> & Pick<VisitDTO, 'id' | 'status'>): VisitDTO {
  return {
    slotStart: null,
    eta: { at: null },
    times: { calledAt: null },
    queuePosition: null,
    ...patch,
  } as VisitDTO;
}

describe('gateAnswer', () => {
  const base = { pending: null, lastRead: null, barrier: 'closed' as const, plantNow: NOW, speed: 10 };

  it('без чтений — ждать', () => {
    expect(gateAnswer(base)).toEqual({ answer: 'wait', read: null });
  });

  it('чтение, ждущее охрану, — проверить', () => {
    const pending = read({ decision: 'confirm', reason: 'fuzzy_match' });
    expect(gateAnswer({ ...base, pending, lastRead: pending }).answer).toBe('check');
  });

  it('свежее автоматическое открытие — пропустить', () => {
    expect(gateAnswer({ ...base, lastRead: read() }).answer).toBe('pass');
  });

  it('свежесть считается в реальных секундах, а не в ускоренном времени завода', () => {
    // 150 с завода при ×10 — это 15 реальных секунд: машина ещё у ворот.
    expect(gateAnswer({ ...base, lastRead: read({ at: NOW - 150_000 }) }).answer).toBe('pass');
    const stale = NOW - (FRESH_READ_REAL_MS + 1_000) * 10;
    expect(gateAnswer({ ...base, lastRead: read({ at: stale }) }).answer).toBe('wait');
  });

  it('пока шлагбаум поднят, ответ «пропустить» держится', () => {
    const old = read({ at: NOW - 3_600_000 });
    expect(gateAnswer({ ...base, lastRead: old, barrier: 'open' }).answer).toBe('pass');
    expect(gateAnswer({ ...base, lastRead: old, barrier: 'open', laneClear: false }).answer).toBe('pass');
  });

  it('стрелу держит препятствие, а полоса пуста — после окна свежести ответ «ждать», а не «пропустить»', () => {
    // 5 мин завода при ×10 — 30 реальных секунд: дольше окна свежести.
    const old = read({ at: NOW - 300_000 });
    const result = gateAnswer({ ...base, lastRead: old, barrier: 'open', laneClear: true });
    expect(result.answer).toBe('wait');
    expect(result.read?.id).toBe('r1');
    // Только что прочитанная машина ещё «у ворот», даже если петля уже свободна.
    expect(gateAnswer({ ...base, lastRead: read({ at: NOW - 30_000 }), barrier: 'open', laneClear: true }).answer).toBe('pass');
  });

  it('отказ охраны — не пускать', () => {
    expect(gateAnswer({ ...base, lastRead: read({ decision: 'deny', reason: 'denied' }) }).answer).toBe(
      'stop',
    );
  });

  it('пропуск охраной не просит решения повторно', () => {
    const opened = read({ decision: 'manual', reason: 'operator_open' });
    expect(needsOperator(opened)).toBe(false);
    expect(readOutcome(opened)).toBe('passedByGuard');
    expect(gateAnswer({ ...base, lastRead: opened }).answer).toBe('pass');
  });
});

describe('visitLine — строка под номером в ответе поста', () => {
  it('запись известна — подробности', () => {
    expect(visitLine(read(), visit({ id: 'v1', status: 'at_gate' }))).toBe('details');
  });

  it('чтение совпало с записью, а записи на экране нет (открыли после проезда) — «Запись найдена», не «записи нет»', () => {
    expect(visitLine(read({ matchedVisitId: 'v1' }), null)).toBe('matched');
  });

  it('записи на номер нет — так и пишем', () => {
    const unknown = read({ matchedVisitId: null, decision: 'manual', reason: 'no_visit' });
    expect(visitLine(unknown, null)).toBe('none');
  });
});

describe('groupExpected', () => {
  it('вызванные и стоянка — всегда, «в пути» — только ближайший час', () => {
    const visits = [
      visit({ id: 'late', status: 'booked', slotStart: NOW + SOON_HORIZON_MS + 60_000 }),
      visit({ id: 'soon', status: 'en_route', slotStart: NOW + 600_000 }),
      visit({ id: 'parked2', status: 'arrived', queuePosition: 2 }),
      visit({ id: 'parked1', status: 'arrived', queuePosition: 1 }),
      visit({ id: 'called', status: 'called', times: { calledAt: NOW - 60_000 } as VisitDTO['times'] }),
    ];
    const view = groupExpected(visits, NOW);
    expect(view.called.map((v) => v.id)).toEqual(['called']);
    expect(view.arrived.map((v) => v.id)).toEqual(['parked1', 'parked2']);
    expect(view.soon.map((v) => v.id)).toEqual(['soon']);
    expect(view.laterCount).toBe(1);
    expect(view.nextLaterAt).toBe(NOW + SOON_HORIZON_MS + 60_000);
  });
});
