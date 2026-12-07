import { describe, expect, it } from 'vitest';
import { driverUrlCandidates } from '@/features/landing/DriverQr';
import { loadLevel } from './LoadBar';
import { splitPlate } from './PlateBadge';
import { nextRovingIndex } from './rovingFocus';

describe('splitPlate', () => {
  it('отделяет код региона, как на табличке образца 2012 г.', () => {
    expect(splitPlate('245kza02')).toEqual({ main: '245 KZA', region: '02' });
    expect(splitPlate('123 AB 01')).toEqual({ main: '123 AB', region: '01' });
    expect(splitPlate('А643КСG')).toEqual({ main: 'A 643 KCG', region: null });
    expect(splitPlate('XYZ')).toEqual({ main: 'XYZ', region: null });
  });
});

describe('loadLevel', () => {
  it('границы уровней загрузки окна', () => {
    expect(loadLevel(2, 6)).toBe('low');
    expect(loadLevel(3, 6)).toBe('medium');
    expect(loadLevel(5, 6)).toBe('medium');
    expect(loadLevel(6, 7)).toBe('high');
    expect(loadLevel(6, 6)).toBe('full');
    expect(loadLevel(0, 0)).toBe('full');
  });
});

describe('nextRovingIndex', () => {
  const key = (k: string) => ({ key: k }) as Parameters<typeof nextRovingIndex>[0];
  it('стрелки по кругу, пропуская недоступные', () => {
    const disabled = (index: number) => index === 1;
    expect(nextRovingIndex(key('ArrowRight'), 0, disabled, 3)).toBe(2);
    expect(nextRovingIndex(key('ArrowRight'), 2, disabled, 3)).toBe(0);
    expect(nextRovingIndex(key('ArrowLeft'), 0, disabled, 3)).toBe(2);
    expect(nextRovingIndex(key('End'), 0, () => false, 3)).toBe(2);
    expect(nextRovingIndex(key('Enter'), 0, () => false, 3)).toBeNull();
  });
});

describe('driverUrlCandidates', () => {
  it('с localhost — сначала адреса локальной сети от сервера', () => {
    expect(
      driverUrlCandidates(['http://192.168.1.10:8080/', 'http://10.0.0.5:8080'], {
        origin: 'http://localhost:5173',
        hostname: 'localhost',
      }),
    ).toEqual(['http://192.168.1.10:8080/driver', 'http://10.0.0.5:8080/driver', 'http://localhost:5173/driver']);
  });

  it('если страницу уже открыли по адресу сети — он первый, без дублей', () => {
    expect(
      driverUrlCandidates(['http://192.168.1.10:8080'], { origin: 'http://192.168.1.10:8080', hostname: '192.168.1.10' }),
    ).toEqual(['http://192.168.1.10:8080/driver']);
  });
});
