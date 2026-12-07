import type { PlateReadDTO } from '@tz/shared';
import { describe, expect, it } from 'vitest';
import { groupReadsByDay, needsDayHeaders } from './readsByDay';

/** UTC+5, как на заводе. */
const OFFSET = 300;
/** 26.11.2026 06:52 по заводу. */
const TODAY_0652 = Date.UTC(2026, 10, 26, 1, 52);
/** 25.11.2026 20:38 по заводу. */
const YESTERDAY_2038 = Date.UTC(2026, 10, 25, 15, 38);

function read(id: string, at: number): PlateReadDTO {
  return { id, at } as PlateReadDTO;
}

describe('groupReadsByDay — журнал проездов по дням', () => {
  it('утром за сегодняшними строками идут вчерашние — это два дня, подписи нужны', () => {
    const reads = [read('a', TODAY_0652), read('b', YESTERDAY_2038), read('c', YESTERDAY_2038 - 30 * 60_000)];
    const days = groupReadsByDay(reads, OFFSET);
    expect(days.map((d) => [d.key, d.reads.map((r) => r.id)])).toEqual([
      ['2026-11-26', ['a']],
      ['2026-11-25', ['b', 'c']],
    ]);
    expect(needsDayHeaders(days, TODAY_0652 + 60_000, OFFSET)).toBe(true);
  });

  it('день считается по часам завода, а не UTC: 00:30 по заводу — уже сегодня', () => {
    const justAfterMidnight = Date.UTC(2026, 10, 25, 19, 30); // 26.11 00:30 по заводу
    expect(groupReadsByDay([read('a', justAfterMidnight)], OFFSET)[0]?.key).toBe('2026-11-26');
  });

  it('только сегодняшние проезды — без подписей; только вчерашние — подписываем', () => {
    const today = groupReadsByDay([read('a', TODAY_0652)], OFFSET);
    expect(needsDayHeaders(today, TODAY_0652, OFFSET)).toBe(false);
    const yesterday = groupReadsByDay([read('b', YESTERDAY_2038)], OFFSET);
    expect(needsDayHeaders(yesterday, TODAY_0652, OFFSET)).toBe(true);
    expect(needsDayHeaders([], TODAY_0652, OFFSET)).toBe(false);
  });
});
