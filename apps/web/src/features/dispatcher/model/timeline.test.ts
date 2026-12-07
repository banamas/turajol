import { MINUTE, startOfLocalDay } from '@tz/shared';
import { describe, expect, it } from 'vitest';
import { DEMO_NOW, makeVisit } from './fixtures';
import { buildTimeline, currentRowIndex, wasMoved, windowsFromSettings } from './timeline';

const SETTINGS = { slotMinutes: 30, slotCapacity: 6, workdayStart: '07:00', workdayEnd: '21:00', utcOffsetMin: 300 };
const DAY_START = startOfLocalDay(DEMO_NOW, 300);
const at = (hour: number, minute = 0) => DAY_START + (hour * 60 + minute) * MINUTE;

describe('лента окон', () => {
  const slots = windowsFromSettings(DEMO_NOW, SETTINGS);

  it('без данных сервера строит окна 07:00–21:00 по 30 минут', () => {
    expect(slots).toHaveLength(28);
    expect(slots[0]!.start).toBe(at(7));
    expect(slots[27]!.end).toBe(at(21));
    expect(slots.every((s) => s.capacity === 6)).toBe(true);
  });

  it('раскладывает визиты по окнам, без окна — отдельно', () => {
    const timeline = buildTimeline(slots, [
      makeVisit({ id: 'a', slotStart: at(10), status: 'completed' }),
      makeVisit({ id: 'b', slotStart: at(10), status: 'weigh_in' }),
      makeVisit({ id: 'c', slotStart: at(10), status: 'cancelled' }),
      makeVisit({ id: 'walk', slotStart: null, status: 'at_gate', channel: 'walk_in' }),
      makeVisit({ id: 'gone', slotStart: null, status: 'completed' }),
    ]);
    const row = timeline.rows.find((r) => r.start === at(10))!;
    // В работе — первыми, завершённые и отменённые — в конце.
    expect(row.visits.map((v) => v.id)).toEqual(['b', 'a', 'c']);
    expect(row.booked).toBe(2);
    expect(timeline.unslotted.map((v) => v.id)).toEqual(['walk']);
    expect(timeline.bookedTotal).toBe(2);
  });

  it('находит текущее окно и держится краёв дня', () => {
    expect(currentRowIndex(slots.map((s) => ({ ...s, visits: [] })), at(10, 5))).toBe(6);
    expect(currentRowIndex(slots.map((s) => ({ ...s, visits: [] })), at(5))).toBe(0);
    expect(currentRowIndex(slots.map((s) => ({ ...s, visits: [] })), at(23))).toBe(27);
  });

  it('замечает перенос окна', () => {
    expect(wasMoved(makeVisit({ id: 'm', originalSlotStart: at(10), slotStart: at(11) }))).toBe(true);
    expect(wasMoved(makeVisit({ id: 's', originalSlotStart: at(10), slotStart: at(10) }))).toBe(false);
  });
});
