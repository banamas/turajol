/**
 * Дата и смена отчёта живут в адресе (?date=2026-11-29&shift=day): ссылку на отчёт можно переслать,
 * а F5 не сбрасывает выбор. По умолчанию — смена, которая идёт сейчас (в 07:45 это ночная смена,
 * начавшаяся вчера в 20:00), а не пустая дневная, которая ещё не началась.
 */
import { atLocalTime, DAY, localDateKey, parseHm, parseLocalDate, type ShiftDTO } from '@tz/shared';
import { useCallback } from 'react';
import { useSearchParams } from 'react-router';
import { useBootstrap } from '@/lib/bootstrap';
import { getPlantNow } from '@/lib/store';

/** Значение переключателя «Сутки» (без смены). */
export const WHOLE_DAY = 'day-all';

const DATE_KEY = /^\d{4}-\d{2}-\d{2}$/;

export interface ReportParams {
  date: string;
  /** null — отчёт за сутки. */
  shiftId: string | null;
  shift: ShiftDTO | null;
  setDate: (date: string) => void;
  setShift: (shiftId: string | null) => void;
}

export function useReportParams(): ReportParams {
  const { settings } = useBootstrap();
  const [params, setParams] = useSearchParams();
  const now = getPlantNow();
  const today = localDateKey(now, settings.utcOffsetMin);
  const rawDate = params.get('date');
  const rawShift = params.get('shift');
  const running =
    rawDate === null && rawShift === null ? currentShift(now, settings.shifts, settings.utcOffsetMin) : null;
  const date = rawDate && DATE_KEY.test(rawDate) ? rawDate : (running?.date ?? today);
  const shiftId =
    rawShift === WHOLE_DAY
      ? null
      : (settings.shifts.find((s) => s.id === rawShift)?.id ??
        running?.shiftId ??
        settings.shifts[0]?.id ??
        null);
  const shift = settings.shifts.find((s) => s.id === shiftId) ?? null;

  // Меняя одно, закрепляем и другое: иначе выбор смены сбросил бы дату «текущей смены» (вчерашняя ночь) на сегодня.
  const update = useCallback(
    (nextDate: string, nextShift: string) =>
      setParams(
        (current) => {
          const next = new URLSearchParams(current);
          next.set('date', nextDate);
          next.set('shift', nextShift);
          return next;
        },
        { replace: true },
      ),
    [setParams],
  );

  return {
    date,
    shiftId,
    shift,
    setDate: (value) => update(value, shiftId ?? WHOLE_DAY),
    setShift: (value) => update(date, value ?? WHOLE_DAY),
  };
}

/** Начало и конец отчётного периода (мс): смена может переходить через полночь (ночная 20:00–08:00). */
export function reportPeriod(
  date: string,
  shift: ShiftDTO | null,
  utcOffsetMin: number,
): { from: number; to: number } {
  const dayStart = parseLocalDate(date, utcOffsetMin);
  if (!shift) return { from: dayStart, to: dayStart + DAY };
  const from = atLocalTime(dayStart, shift.start, utcOffsetMin);
  const crossesMidnight = parseHm(shift.end) <= parseHm(shift.start);
  const to = atLocalTime(dayStart + (crossesMidnight ? DAY : 0), shift.end, utcOffsetMin);
  return { from, to };
}

/** Соседний день: '2026-11-29', −1 → '2026-11-28'. */
export function shiftDate(date: string, days: number, utcOffsetMin: number): string {
  return localDateKey(parseLocalDate(date, utcOffsetMin) + days * DAY, utcOffsetMin);
}

/** Смена, которая идёт в момент now, и дата её начала; null — смен в настройках нет или ни одна не идёт. */
export function currentShift(
  now: number,
  shifts: readonly ShiftDTO[],
  utcOffsetMin: number,
): { date: string; shiftId: string } | null {
  const today = localDateKey(now, utcOffsetMin);
  for (const date of [today, shiftDate(today, -1, utcOffsetMin)]) {
    for (const shift of shifts) {
      const { from, to } = reportPeriod(date, shift, utcOffsetMin);
      if (from <= now && now < to) return { date, shiftId: shift.id };
    }
  }
  return null;
}
