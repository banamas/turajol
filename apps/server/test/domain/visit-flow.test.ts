import {
  VISIT_STATUSES,
  type VisitStatus,
  assertTransition,
  canTransition,
  driverStage,
  isFinalStatus,
  isOnSiteStatus,
  isPreGateStatus,
  nextStatuses,
  VISIT_MAIN_PATH,
  VISIT_TRANSITIONS,
  VisitTransitionError,
  visitProgress,
} from '@tz/shared';
import { describe, expect, it } from 'vitest';

describe('переходы статусов визита', () => {
  it('основной путь проходится переход за переходом', () => {
    for (let i = 1; i < VISIT_MAIN_PATH.length; i++) {
      expect(canTransition(VISIT_MAIN_PATH[i - 1]!, VISIT_MAIN_PATH[i]!)).toBe(true);
    }
  });

  it('таблица покрывает все статусы и ссылается только на существующие', () => {
    for (const s of VISIT_STATUSES) {
      expect(VISIT_TRANSITIONS[s]).toBeDefined();
      for (const next of nextStatuses(s)) expect(VISIT_STATUSES).toContain(next);
    }
  });

  it('финальные статусы — тупики', () => {
    for (const s of ['completed', 'cancelled', 'no_show'] as VisitStatus[]) {
      expect(isFinalStatus(s)).toBe(true);
      expect(nextStatuses(s)).toEqual([]);
    }
    expect(isFinalStatus('hold')).toBe(false);
  });

  it('вызов истёк — назад в ожидание; камера узнала без геозоны — сразу на КПП', () => {
    expect(canTransition('called', 'arrived')).toBe(true);
    expect(canTransition('booked', 'at_gate')).toBe(true);
    expect(canTransition('en_route', 'at_gate')).toBe(true);
  });

  it('нельзя перепрыгнуть взвешивание или вернуться из завершённого', () => {
    expect(canTransition('at_gate', 'weigh_out')).toBe(false);
    expect(canTransition('completed', 'booked')).toBe(false);
    expect(canTransition('booked', 'called')).toBe(false);
    expect(() => assertTransition('weigh_in', 'completed')).toThrow(VisitTransitionError);
    expect(() => assertTransition('weigh_out', 'completed')).not.toThrow();
  });

  it('проверка (hold) возвращает на любой шаг на территории, выпускает или отказывает', () => {
    for (const s of ['at_gate', 'weigh_in', 'processing', 'weigh_out'] as VisitStatus[]) {
      expect(canTransition(s, 'hold')).toBe(true);
      expect(canTransition('hold', s)).toBe(true);
    }
    expect(canTransition('hold', 'completed')).toBe(true);
    expect(canTransition('hold', 'cancelled')).toBe(true);
  });

  it('группы статусов', () => {
    expect(isOnSiteStatus('weigh_in')).toBe(true);
    expect(isOnSiteStatus('arrived')).toBe(false);
    expect(isPreGateStatus('called')).toBe(true);
    expect(isPreGateStatus('at_gate')).toBe(false);
  });
});

describe('этапы для водителя', () => {
  it('статус → этап ленты «Мой рейс»', () => {
    expect(driverStage('booked')).toBe('booked');
    expect(driverStage('en_route')).toBe('on_the_way');
    expect(driverStage('arrived')).toBe('waiting');
    expect(driverStage('called')).toBe('go_to_gate');
    expect(driverStage('at_gate')).toBe('weighing');
    expect(driverStage('processing')).toBe('processing');
    expect(driverStage('weigh_out')).toBe('weighing');
    expect(driverStage('completed')).toBe('done');
    expect(driverStage('no_show')).toBe('cancelled');
  });

  it('задержанный визит показывается на шаге, где его остановили', () => {
    expect(driverStage('hold', {})).toBe('go_to_gate');
    expect(driverStage('hold', { weigh1At: 1 })).toBe('weighing');
    expect(driverStage('hold', { weigh1At: 1, processingAt: 2 })).toBe('processing');
    expect(driverStage('hold', { weigh1At: 1, processingAt: 2, weigh2At: 3 })).toBe('weighing');
  });

  it('номер шага растёт монотонно по основному пути', () => {
    const steps = VISIT_MAIN_PATH.map((s) => visitProgress(s).step);
    expect(steps).toEqual([...steps].sort((a, b) => a - b));
    expect(visitProgress('completed')).toMatchObject({ step: 8, totalSteps: 9, held: false, closed: false });
    expect(visitProgress('cancelled')).toMatchObject({ closed: true, stage: 'cancelled' });
    expect(visitProgress('hold', { weigh1At: 1, processingAt: 2, weigh2At: 3 })).toMatchObject({
      held: true,
      step: VISIT_MAIN_PATH.indexOf('weigh_out'),
    });
  });
});
