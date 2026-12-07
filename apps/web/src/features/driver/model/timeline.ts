/**
 * Лента этапов рейса: «Записан → В пути → Стоянка → КПП → Взвешивание → Разгрузка → Второе взвешивание →
 * Выезд с завода».
 * Номер шага берём из общей таблицы визита (visitProgress из @tz/shared), поэтому лента
 * никогда не «откатывается» назад, даже если визит задержан на проверке.
 */
import { visitProgress, type VisitDTO } from '@tz/shared';

export const TIMELINE_STEPS = [
  'booked',
  'on_the_way',
  'waiting',
  'go_to_gate',
  'weigh_in',
  'processing',
  'weigh_out',
  'done',
] as const;
export type TimelineStepId = (typeof TIMELINE_STEPS)[number];

/**
 * С какого шага основного пути (VISIT_MAIN_PATH) начинается этап ленты.
 * at_gate (шаг 4) относим к первому взвешиванию: шлагбаум открыт — следующее действие водителя на весах.
 */
const STEP_START: Readonly<Record<TimelineStepId, number>> = {
  booked: 0,
  on_the_way: 1,
  waiting: 2,
  go_to_gate: 3,
  weigh_in: 4,
  processing: 6,
  weigh_out: 7,
  done: 8,
};

export type TimelineState = 'done' | 'current' | 'pending';

export interface TimelineItem {
  id: TimelineStepId;
  state: TimelineState;
}

export interface Timeline {
  items: TimelineItem[];
  /** Визит задержан на проверке — у текущего этапа показываем плашку «Проверка». */
  held: boolean;
  /** Визит закрыт без завершения (отмена, неявка) — ленту не показываем. */
  closed: boolean;
}

function stateOf(step: number, start: number, end: number): TimelineState {
  if (step >= end) return 'done';
  if (step >= start) return 'current';
  return 'pending';
}

/** Шаг основного пути, после которого рейс закрыт: «Выезд с завода» выполнен. */
const COMPLETED_STEP = STEP_START.done + 1;

/**
 * Шаг ленты с учётом записанного веса: статус на весах меняется, только когда машина съедет
 * с платформы, а водителю следующий этап нужен сразу, как только вес записан.
 */
function effectiveStep(visit: VisitDTO, step: number): number {
  if (visit.status === 'completed') return COMPLETED_STEP;
  if (visit.status === 'weigh_in' && visit.times.weigh1At !== null) return STEP_START.processing;
  if (visit.status === 'processing' && visit.weighbridgeId !== null) return STEP_START.weigh_out;
  if (visit.status === 'weigh_out' && visit.times.weigh2At !== null) return STEP_START.done;
  return step;
}

export function buildTimeline(visit: VisitDTO): Timeline {
  const progress = visitProgress(visit.status, visit.times);
  const step = progress.held ? progress.step : effectiveStep(visit, progress.step);
  const items = TIMELINE_STEPS.map((id, index): TimelineItem => {
    const start = STEP_START[id];
    const next = TIMELINE_STEPS[index + 1];
    // «Выезд с завода» текущий, когда второй вес записан, и выполнен, когда рейс закрыт.
    const end = next === undefined ? COMPLETED_STEP : STEP_START[next];
    return { id, state: stateOf(step, start, end) };
  });
  return { items, held: progress.held, closed: progress.closed };
}
