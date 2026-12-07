import type { ScaleSensorsDTO } from '@tz/shared';
import { describe, expect, it } from 'vitest';
import {
  footprintM,
  loadCells,
  loadCenterM,
  platformMeaning,
  PLATFORM_LENGTH_M,
  systemCheckingWeight,
} from './platform';

const QUIET: ScaleSensorsDTO = {
  cellsKg: [0, 0, 0, 0, 0, 0],
  entryBeamBlocked: false,
  exitBeamBlocked: false,
  lightEntry: 'green',
  lightExit: 'red',
  terminalStable: true,
  zeroOk: true,
  link: 'ok',
};

describe('loadCells', () => {
  it('6 датчиков — три пары: у въезда, посередине, у выезда; левый, правый', () => {
    const cells = loadCells([1, 2, 3, 4, 5, 6]);
    const expected = [0.6, 0.6, 9, 9, 17.4, 17.4];
    cells.forEach((cell, i) => expect(cell.xM).toBeCloseTo(expected[i]!, 9));
    expect(cells.map((c) => c.side)).toEqual(['left', 'right', 'left', 'right', 'left', 'right']);
  });

  it('8 датчиков — четыре пары равномерно', () => {
    const xs = loadCells(new Array(8).fill(0)).map((c) => c.xM);
    expect(xs[0]).toBe(0.6);
    expect(xs[7]).toBeCloseTo(PLATFORM_LENGTH_M - 0.6, 9);
    expect(xs[2]).toBeCloseTo(0.6 + 16.8 / 3, 9);
  });
});

describe('loadCenterM', () => {
  it('равная нагрузка — центр платформы', () => {
    expect(loadCenterM(loadCells([4000, 4000, 4000, 4000, 4000, 4000]))).toBeCloseTo(9, 9);
  });

  it('груз у выезда смещает центр к выезду', () => {
    expect(loadCenterM(loadCells([500, 500, 3000, 3000, 9000, 9000]))!).toBeGreaterThan(12);
  });

  it('пустая платформа (меньше тонны) — null', () => {
    expect(loadCenterM(loadCells([100, 100, 50, 50, 0, 0]))).toBeNull();
  });
});

describe('platformMeaning', () => {
  it('пусто, ноль в норме — можно заезжать', () => {
    expect(platformMeaning(QUIET, 0, true, false)).toBe('empty');
  });

  it('пусто, но ноль сбит', () => {
    expect(platformMeaning({ ...QUIET, zeroOk: false }, 40, true, false)).toBe('zeroOff');
  });

  it('луч перекрыт на пустых весах — машина заезжает или съезжает', () => {
    expect(platformMeaning({ ...QUIET, entryBeamBlocked: true }, 300, true, false)).toBe('drivingOn');
    expect(platformMeaning({ ...QUIET, exitBeamBlocked: true }, 300, true, false)).toBe('drivingOff');
  });

  it('машина на весах и луч перекрыт подтверждённо — колесо на краю, вес не фиксируется', () => {
    expect(platformMeaning({ ...QUIET, entryBeamBlocked: true }, 24_000, true, true)).toBe('edgeEntry');
    expect(platformMeaning({ ...QUIET, exitBeamBlocked: true }, 24_000, true, true)).toBe('edgeExit');
  });

  it('луч перекрыт под машиной, но ещё не подтверждено — это заезд или съезд, а не нарушение', () => {
    expect(platformMeaning({ ...QUIET, entryBeamBlocked: true }, 24_000, true, false)).toBe('drivingOn');
    expect(platformMeaning({ ...QUIET, exitBeamBlocked: true }, 24_000, true, false)).toBe('drivingOff');
  });

  it('стоит ровно и стабильно — вес записывается; колеблется — ждём', () => {
    expect(platformMeaning(QUIET, 24_000, true, false)).toBe('steady');
    expect(platformMeaning({ ...QUIET, terminalStable: false }, 24_000, true, false)).toBe('settling');
  });

  it('терминал «стабильно», а система ещё проверяет — не «можно фиксировать», а «проверяем»', () => {
    const checking = systemCheckingWeight('not_stable');
    expect(checking).toBe(true);
    expect(platformMeaning(QUIET, 24_000, true, false, checking)).toBe('checking');
    // Терминал сам видит колебания — это главнее.
    expect(platformMeaning({ ...QUIET, terminalStable: false }, 24_000, true, false, checking)).toBe('settling');
    // Система согласна (ничто не мешает записи) или вес уже записан — «стоит ровно».
    expect(platformMeaning(QUIET, 24_000, true, false, systemCheckingWeight(null))).toBe('steady');
    expect(systemCheckingWeight('beam_blocked')).toBe(false);
  });

  it('нет связи с терминалом важнее всего', () => {
    expect(platformMeaning({ ...QUIET, link: 'lost', entryBeamBlocked: true }, 24_000, true, true)).toBe(
      'noLink',
    );
    expect(platformMeaning(QUIET, 24_000, false, false)).toBe('noLink');
  });
});

describe('footprintM', () => {
  it('по центру нагрузки и внутри платформы', () => {
    const [start, end] = footprintM(9, QUIET)!;
    expect(start).toBeGreaterThan(0);
    expect(end).toBeLessThan(PLATFORM_LENGTH_M);
    expect((start + end) / 2).toBeCloseTo(9, 9);
  });

  it('луч въезда перекрыт — след заходит за въездной торец', () => {
    expect(footprintM(6, { ...QUIET, entryBeamBlocked: true })![0]).toBeLessThan(0);
    expect(footprintM(12, { ...QUIET, exitBeamBlocked: true })![1]).toBeGreaterThan(PLATFORM_LENGTH_M);
  });

  it('пусто — null', () => {
    expect(footprintM(null, QUIET)).toBeNull();
  });
});
