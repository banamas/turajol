/**
 * Журнал проездов по дням: сервер отдаёт последние проезды подряд, и рано утром за сегодняшними
 * строками идут вчерашние вечерние (06:52, затем 20:38, 20:30…) — без подписи дня порядок выглядит
 * сломанным. Делим строки на дни (в часовом поясе завода) и подписываем день, когда их больше одного
 * или единственный день — не сегодня.
 */
import { localDateKey, type PlateReadDTO } from '@tz/shared';

export interface ReadsDay {
  /** «2026-11-26» — день завода. */
  readonly key: string;
  /** Время первой строки дня — для подписи «Вчера, 25.11». */
  readonly at: number;
  readonly reads: readonly PlateReadDTO[];
}

/** Строки по дням в исходном порядке (сервер сортирует от новых к старым). */
export function groupReadsByDay(reads: readonly PlateReadDTO[], utcOffsetMin: number): ReadsDay[] {
  const days: { key: string; at: number; reads: PlateReadDTO[] }[] = [];
  for (const read of reads) {
    const key = localDateKey(read.at, utcOffsetMin);
    const last = days.at(-1);
    if (last && last.key === key) last.reads.push(read);
    else days.push({ key, at: read.at, reads: [read] });
  }
  return days;
}

/** Подписывать ли дни: в журнале не только сегодняшние проезды. */
export function needsDayHeaders(days: readonly ReadsDay[], now: number, utcOffsetMin: number): boolean {
  if (days.length > 1) return true;
  const only = days[0];
  return only !== undefined && only.key !== localDateKey(now, utcOffsetMin);
}
