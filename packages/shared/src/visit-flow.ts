/**
 * Жизненный цикл визита: допустимые переходы статусов и этапы, которые видит водитель.
 * Единая таблица для сервера (проверка каждого изменения) и клиента (лента «Мой рейс»).
 *
 *   booked → en_route → arrived → called → at_gate → weigh_in → processing → weigh_out → completed
 *      ↘ cancelled / no_show                ↘ hold (проверка) ↗
 *
 * Машина без записи создаётся сразу в at_gate (channel = 'walk_in'); камера может узнать записанную
 * машину и без геозоны — поэтому из booked/en_route можно сразу в at_gate.
 */
import type { VisitStatus } from './constants';

/** Статусы, в которых визит может быть создан. */
export const INITIAL_VISIT_STATUSES: readonly VisitStatus[] = ['booked', 'at_gate'];

/** Основной путь визита — для ленты прогресса. */
export const VISIT_MAIN_PATH: readonly VisitStatus[] = [
  'booked',
  'en_route',
  'arrived',
  'called',
  'at_gate',
  'weigh_in',
  'processing',
  'weigh_out',
  'completed',
];

export const VISIT_TRANSITIONS: Readonly<Record<VisitStatus, readonly VisitStatus[]>> = {
  booked: ['en_route', 'arrived', 'at_gate', 'cancelled', 'no_show'],
  en_route: ['arrived', 'at_gate', 'cancelled', 'no_show'],
  // Вызов истёк → снова arrived (переход called → arrived).
  arrived: ['called', 'at_gate', 'cancelled'],
  called: ['arrived', 'at_gate', 'cancelled'],
  // Развернули на КПП (нет документов) — cancelled; неизвестный номер — hold.
  at_gate: ['weigh_in', 'hold', 'cancelled'],
  weigh_in: ['processing', 'hold'],
  processing: ['weigh_out', 'hold'],
  weigh_out: ['completed', 'hold'],
  // Решение диспетчера: вернуть на нужный шаг (перевзвесить, догрузить/разгрузить), выпустить или отказать.
  hold: ['at_gate', 'weigh_in', 'processing', 'weigh_out', 'completed', 'cancelled'],
  completed: [],
  cancelled: [],
  no_show: [],
};

export function canTransition(from: VisitStatus, to: VisitStatus): boolean {
  return VISIT_TRANSITIONS[from].includes(to);
}

export function nextStatuses(from: VisitStatus): readonly VisitStatus[] {
  return VISIT_TRANSITIONS[from];
}

export class VisitTransitionError extends Error {
  constructor(
    readonly from: VisitStatus,
    readonly to: VisitStatus,
  ) {
    super(`Недопустимый переход визита: ${from} → ${to}`);
    this.name = 'VisitTransitionError';
  }
}

/** Бросает VisitTransitionError, если переход не разрешён таблицей. */
export function assertTransition(from: VisitStatus, to: VisitStatus): void {
  if (!canTransition(from, to)) throw new VisitTransitionError(from, to);
}

export function isFinalStatus(s: VisitStatus): boolean {
  return VISIT_TRANSITIONS[s].length === 0;
}

/** На территории завода (после шлагбаума). */
export function isOnSiteStatus(s: VisitStatus): boolean {
  return s === 'at_gate' || s === 'weigh_in' || s === 'processing' || s === 'weigh_out' || s === 'hold';
}

/** До въезда: ещё не прошёл КПП. */
export function isPreGateStatus(s: VisitStatus): boolean {
  return s === 'booked' || s === 'en_route' || s === 'arrived' || s === 'called';
}

// ───────────────────────────── Этапы для водителя ─────────────────────────────

/**
 * Этапы ленты «Мой рейс» простыми словами: «Записан», «В пути», «Ждите», «Проезжайте к КПП»,
 * «Взвешивание», «Разгрузка/погрузка», «Готово», «Отменён».
 */
export const DRIVER_STAGES = [
  'booked',
  'on_the_way',
  'waiting',
  'go_to_gate',
  'weighing',
  'processing',
  'done',
  'cancelled',
] as const;
export type DriverStage = (typeof DRIVER_STAGES)[number];

/** Отметки прогресса, по которым понятно, на каком шаге задержали визит (VisitDTO.times подходит). */
export interface VisitProgressMarks {
  readonly weigh1At?: number | null;
  readonly processingAt?: number | null;
  readonly weigh2At?: number | null;
}

const STAGE_BY_STATUS: Readonly<Record<Exclude<VisitStatus, 'hold'>, DriverStage>> = {
  booked: 'booked',
  en_route: 'on_the_way',
  arrived: 'waiting',
  called: 'go_to_gate',
  // Шлагбаум открыт — следующий шаг водителя: заехать на весы.
  at_gate: 'weighing',
  weigh_in: 'weighing',
  processing: 'processing',
  weigh_out: 'weighing',
  completed: 'done',
  cancelled: 'cancelled',
  no_show: 'cancelled',
};

/** Задержанный визит показываем на том этапе, где его остановили (плюс отдельная плашка «Проверка»). */
function heldStage(marks: VisitProgressMarks): DriverStage {
  if (marks.weigh1At == null) return 'go_to_gate';
  if (marks.processingAt == null) return 'weighing';
  if (marks.weigh2At == null) return 'processing';
  return 'weighing';
}

export function driverStage(status: VisitStatus, marks: VisitProgressMarks = {}): DriverStage {
  return status === 'hold' ? heldStage(marks) : STAGE_BY_STATUS[status];
}

export interface VisitProgress {
  readonly stage: DriverStage;
  /** Номер шага на основном пути (0 — записан, VISIT_MAIN_PATH.length − 1 — завершён); монотонно растёт. */
  readonly step: number;
  readonly totalSteps: number;
  /** Визит задержан на проверке. */
  readonly held: boolean;
  /** Визит закрыт без завершения (отмена, неявка). */
  readonly closed: boolean;
}

function heldStep(marks: VisitProgressMarks): number {
  if (marks.weigh1At == null) return VISIT_MAIN_PATH.indexOf('at_gate');
  if (marks.processingAt == null) return VISIT_MAIN_PATH.indexOf('weigh_in');
  if (marks.weigh2At == null) return VISIT_MAIN_PATH.indexOf('processing');
  return VISIT_MAIN_PATH.indexOf('weigh_out');
}

export function visitProgress(status: VisitStatus, marks: VisitProgressMarks = {}): VisitProgress {
  const closed = status === 'cancelled' || status === 'no_show';
  const step = status === 'hold' ? heldStep(marks) : closed ? 0 : VISIT_MAIN_PATH.indexOf(status);
  return {
    stage: driverStage(status, marks),
    step,
    totalSteps: VISIT_MAIN_PATH.length,
    held: status === 'hold',
    closed,
  };
}
