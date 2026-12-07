import { describe, expect, it } from 'vitest';
import { closestPlates, diffPlates } from './plateDiff';

describe('diffPlates', () => {
  it('подсвечивает отличающиеся символы записанного номера', () => {
    const chars = diffPlates('347KTX03', '347KTX02');
    expect(chars.map((c) => c.char).join('')).toBe('347 KTX 02');
    expect(chars.filter((c) => c.differs).map((c) => c.char)).toEqual(['2']);
  });

  it('не подсвечивает ничего при разной длине', () => {
    expect(diffPlates('347KT02', '347KTX02').some((c) => c.differs)).toBe(false);
  });
});

describe('closestPlates', () => {
  it('сортирует по расстоянию и отбрасывает далёкие', () => {
    const plates = ['347KTX02', '347KTX09', '111AAA01'];
    const matches = closestPlates('347KTX02', plates, (p) => p, { maxDistance: 2, limit: 5 });
    expect(matches.map((m) => [m.item, m.distance])).toEqual([
      ['347KTX02', 0],
      ['347KTX09', 1],
    ]);
  });
});
