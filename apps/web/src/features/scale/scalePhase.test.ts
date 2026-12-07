import type { ScaleStateDTO, VisitDTO } from '@tz/shared';
import { describe, expect, it } from 'vitest';
import { canAssign, offlineTruckOnPlatform, offlineTruckShown, scalePhase } from './scalePhase';

function state(patch: Partial<ScaleStateDTO> = {}): ScaleStateDTO {
  return {
    id: 'wb1',
    name: { ru: 'Весовая №1', kk: 'Таразы №1', en: 'Weighbridge 1' },
    kg: 0,
    stable: false,
    online: true,
    visitId: null,
    plate: null,
    step: 'idle',
    updatedAt: 0,
    sensors: null,
    captureBlock: null,
    ...patch,
  };
}

function visit(weights: Partial<VisitDTO['weights']> = {}): VisitDTO {
  return {
    id: 'v1',
    weights: {
      firstKg: null,
      secondKg: null,
      netKg: null,
      diffKg: null,
      diffPct: null,
      toleranceKg: null,
      verdict: null,
      ...weights,
    },
  } as VisitDTO;
}

describe('scalePhase', () => {
  it('нет связи с терминалом важнее всего', () => {
    expect(
      scalePhase({ state: state({ online: false, visitId: 'v1' }), visit: visit(), stalled: false }),
    ).toBe('offline');
  });

  it('пустые весы без очереди — свободны; груз без назначения — внимание', () => {
    expect(scalePhase({ state: state(), visit: undefined, stalled: false })).toBe('free');
    expect(scalePhase({ state: state({ kg: 24_000 }), visit: undefined, stalled: false })).toBe('unassigned');
  });

  it('машина назначена, но платформа пуста — заезжайте', () => {
    expect(
      scalePhase({ state: state({ visitId: 'v1', step: 'first' }), visit: visit(), stalled: false }),
    ).toBe('driveOn');
  });

  it('машина на платформе — взвешивание, без стабилизации больше минуты — внимание', () => {
    const loaded = state({ visitId: 'v1', step: 'first', kg: 38_000 });
    expect(scalePhase({ state: loaded, visit: visit(), stalled: false })).toBe('weighing');
    expect(scalePhase({ state: loaded, visit: visit(), stalled: true })).toBe('stalled');
    expect(scalePhase({ state: { ...loaded, stable: true }, visit: visit(), stalled: true })).toBe(
      'weighing',
    );
  });

  it('вес записан — итог по вердикту', () => {
    const first = state({ visitId: 'v1', step: 'first', kg: 38_000, stable: true });
    expect(scalePhase({ state: first, visit: visit({ firstKg: 38_000 }), stalled: false })).toBe('doneFirst');
    const second = state({ visitId: 'v1', step: 'second', kg: 14_000, stable: true });
    const done = { firstKg: 38_000, secondKg: 14_000, netKg: 24_000 };
    expect(scalePhase({ state: second, visit: visit({ ...done, verdict: 'ok' }), stalled: false })).toBe(
      'doneOk',
    );
    expect(scalePhase({ state: second, visit: visit({ ...done, verdict: 'warning' }), stalled: false })).toBe(
      'doneWarning',
    );
    expect(
      scalePhase({ state: second, visit: visit({ ...done, verdict: 'critical' }), stalled: false }),
    ).toBe('doneHold');
    expect(scalePhase({ state: second, visit: visit(done), stalled: false })).toBe('doneNoWaybill');
  });

  it('терминал сообщил «нет связи» — это главное, даже если показание ещё висит', () => {
    expect(scalePhase({ state: state({ captureBlock: 'offline' }), visit: undefined, stalled: false })).toBe(
      'offline',
    );
  });

  it('колесо на краю — только подтверждённое: пока машина заезжает, это ещё взвешивание', () => {
    const blocked = state({ visitId: 'v1', step: 'first', kg: 29_780, captureBlock: 'beam_blocked' });
    expect(scalePhase({ state: blocked, visit: visit(), stalled: false, edge: true })).toBe('edge');
    expect(scalePhase({ state: blocked, visit: visit(), stalled: false, edge: false })).toBe('weighing');
    // Подтверждение устарело: луч уже свободен — вес пишется как обычно.
    expect(
      scalePhase({ state: { ...blocked, captureBlock: null }, visit: visit(), stalled: false, edge: true }),
    ).toBe('weighing');
    // Колесо на краю важнее «не успокаивается»: сначала поставить машину целиком.
    expect(scalePhase({ state: blocked, visit: visit(), stalled: true, edge: true })).toBe('edge');
  });

  it('поставить другую машину можно только на пустую платформу', () => {
    expect(canAssign(state({ visitId: 'v1' }))).toBe(true);
    expect(canAssign(state({ visitId: 'v1', kg: 20_000 }))).toBe(false);
  });
});

describe('offlineTruckOnPlatform — кого показывать на весах без связи', () => {
  const sensors = (entry: boolean, exit: boolean): ScaleStateDTO['sensors'] => ({
    cellsKg: [],
    entryBeamBlocked: entry,
    exitBeamBlocked: exit,
    lightEntry: 'red',
    lightExit: 'red',
    terminalStable: false,
    zeroOk: true,
    link: 'lost',
  });

  it('машина стоит на платформе, вес не записан — карточка и ручной ввод нужны', () => {
    const s = state({ online: false, captureBlock: 'offline', visitId: 'v1', step: 'first', kg: 36_460 });
    expect(offlineTruckOnPlatform(s, visit())).toBe(true);
  });

  it('вес этого шага уже записан — машина съезжала, когда пропала связь: показывать нечего', () => {
    const s = state({ online: false, captureBlock: 'offline', visitId: 'v1', step: 'first', kg: 23_630 });
    expect(offlineTruckOnPlatform(s, visit({ firstKg: 23_630 }))).toBe(false);
  });

  it('последнее показание — пустая платформа: машины на весах нет', () => {
    const s = state({ online: false, captureBlock: 'offline', visitId: 'v1', step: 'idle', kg: 20 });
    expect(offlineTruckOnPlatform(s, visit())).toBe(false);
  });

  it('вес ещё мал, но луч перекрыт — машина заезжает, её показываем', () => {
    const s = state({ online: false, captureBlock: 'offline', visitId: 'v1', step: 'first', kg: 400, sensors: sensors(true, false) });
    expect(offlineTruckOnPlatform(s, visit())).toBe(true);
  });

  it('без назначенной машины — никого', () => {
    expect(offlineTruckOnPlatform(state({ online: false, kg: 30_000 }), undefined)).toBe(false);
  });
});

describe('offlineTruckShown — тревога сервера важнее догадки по показанию', () => {
  const offline = state({ online: false, captureBlock: 'offline', visitId: 'v1', step: 'first', kg: 0 });

  it('тревоги ещё нет — судим по показанию', () => {
    expect(offlineTruckShown(offline, visit(), undefined)).toBe(false);
    expect(offlineTruckShown({ ...offline, kg: 30_000 }, visit(), undefined)).toBe(true);
  });

  it('тревога назвала машину на весах — показываем её, даже если показание уже ноль', () => {
    expect(offlineTruckShown(offline, visit(), 'v1')).toBe(true);
  });

  it('по тревоге на весах никого (или другая машина) — карточки нет', () => {
    expect(offlineTruckShown({ ...offline, kg: 30_000 }, visit(), null)).toBe(false);
    expect(offlineTruckShown({ ...offline, kg: 30_000 }, visit(), 'v2')).toBe(false);
  });

  it('вес шага записан — карточки нет при любой тревоге', () => {
    expect(offlineTruckShown(offline, visit({ firstKg: 23_630 }), 'v1')).toBe(false);
  });
});
