/**
 * Лента окон на сегодня: строки — окна записи (по умолчанию 07:00–21:00 по 30 мин),
 * в каждой — вместимость, сколько записано и машины этого окна.
 * Окна берём из снимка (там их считает сервер); если их нет — строим по настройкам завода.
 */
import {
  atLocalTime,
  FINAL_STATUSES,
  MINUTE,
  VISIT_MAIN_PATH,
  type SettingsDTO,
  type SlotDTO,
  type VisitDTO,
} from '@tz/shared';

export interface WindowRow {
  readonly start: number;
  readonly end: number;
  readonly capacity: number;
  readonly booked: number;
  readonly visits: readonly VisitDTO[];
}

export interface TimelineModel {
  readonly rows: readonly WindowRow[];
  /** Активные машины без окна: без записи и «в свободные окна». */
  readonly unslotted: readonly VisitDTO[];
  /** Сколько записей сегодня (без отменённых). */
  readonly bookedTotal: number;
}

export type TimelineSettings = Pick<SettingsDTO, 'slotMinutes' | 'slotCapacity' | 'workdayStart' | 'workdayEnd' | 'utcOffsetMin'>;

/** Окна дня по настройкам — запасной вариант, если сервер не прислал окна. */
export function windowsFromSettings(now: number, settings: TimelineSettings): SlotDTO[] {
  const start = atLocalTime(now, settings.workdayStart, settings.utcOffsetMin);
  const end = atLocalTime(now, settings.workdayEnd, settings.utcOffsetMin);
  const step = settings.slotMinutes * MINUTE;
  const slots: SlotDTO[] = [];
  for (let at = start; at + step <= end; at += step) {
    slots.push({
      start: at,
      end: at + step,
      capacity: settings.slotCapacity,
      booked: 0,
      load: 0,
      available: true,
      recommended: false,
      predictedWaitMin: null,
      hints: [],
      tag: null,
      leaveAt: null,
    });
  }
  return slots;
}

/** 0 — в работе, 1 — завершён, 2 — отменён или не приехал. */
function closedness(visit: VisitDTO): number {
  if (visit.status === 'completed') return 1;
  return FINAL_STATUSES.includes(visit.status) ? 2 : 0;
}

function progress(visit: VisitDTO): number {
  return VISIT_MAIN_PATH.indexOf(visit.status === 'hold' ? 'processing' : visit.status);
}

/** Внутри окна: сначала те, кто дальше продвинулся по заводу; завершённые и закрытые — в конце. */
export function compareInWindow(a: VisitDTO, b: VisitDTO): number {
  return closedness(a) - closedness(b) || progress(b) - progress(a) || a.plate.localeCompare(b.plate);
}

function isCounted(visit: VisitDTO): boolean {
  return visit.status !== 'cancelled';
}

export function buildTimeline(slots: readonly SlotDTO[], visits: readonly VisitDTO[]): TimelineModel {
  const ordered = [...slots].sort((a, b) => a.start - b.start);
  const buckets = new Map<number, VisitDTO[]>(ordered.map((slot) => [slot.start, []]));
  const unslotted: VisitDTO[] = [];
  let bookedTotal = 0;

  for (const visit of visits) {
    if (visit.slotStart === null) {
      if (!FINAL_STATUSES.includes(visit.status)) unslotted.push(visit);
      continue;
    }
    const slot = ordered.find((s) => visit.slotStart! >= s.start && visit.slotStart! < s.end);
    if (!slot) continue;
    buckets.get(slot.start)?.push(visit);
    if (isCounted(visit)) bookedTotal += 1;
  }

  const rows = ordered.map((slot): WindowRow => {
    const members = (buckets.get(slot.start) ?? []).sort(compareInWindow);
    // Сервер знает и про резерв, и про отмены; без его данных считаем сами.
    const booked = slot.booked > 0 ? slot.booked : members.filter(isCounted).length;
    return { start: slot.start, end: slot.end, capacity: slot.capacity, booked, visits: members };
  });

  return { rows, unslotted: unslotted.sort(compareInWindow), bookedTotal };
}

/** Индекс окна, в котором сейчас «сейчас»; до начала дня — первое, после конца — последнее. */
export function currentRowIndex(rows: readonly WindowRow[], now: number): number {
  if (rows.length === 0) return -1;
  const index = rows.findIndex((row) => now >= row.start && now < row.end);
  if (index >= 0) return index;
  return now < rows[0]!.start ? 0 : rows.length - 1;
}

/** Был ли визит перенесён с исходного окна (ИИ или диспетчером). */
export function wasMoved(visit: VisitDTO): boolean {
  return visit.originalSlotStart !== null && visit.slotStart !== null && visit.originalSlotStart !== visit.slotStart;
}
