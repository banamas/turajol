/**
 * Машино-места стоянки: место закреплено за машиной, пока она стоит; новые занимают первое свободное.
 */
import { describe, expect, it } from 'vitest';
import { assignStalls } from '../../src/services/parking';

describe('assignStalls', () => {
  it('раздаёт места по времени приезда с первого', () => {
    const stalls = assignStalls(new Map(), [
      { id: 'b', arrivedAt: 200 },
      { id: 'a', arrivedAt: 100 },
    ], 60);
    expect(stalls.get('a')).toBe(1);
    expect(stalls.get('b')).toBe(2);
  });

  it('уехавшая машина освобождает место, остальные своих не меняют', () => {
    const first = assignStalls(new Map(), [
      { id: 'a', arrivedAt: 100 },
      { id: 'b', arrivedAt: 200 },
      { id: 'c', arrivedAt: 300 },
    ], 60);
    const second = assignStalls(first, [
      { id: 'b', arrivedAt: 200 },
      { id: 'c', arrivedAt: 300 },
      { id: 'd', arrivedAt: 400 },
    ], 60);
    expect(second.get('b')).toBe(2);
    expect(second.get('c')).toBe(3);
    // Новая машина — на освободившееся первое место.
    expect(second.get('d')).toBe(1);
    expect(second.has('a')).toBe(false);
  });

  it('мест не хватило — номера не выдаёт', () => {
    const stalls = assignStalls(new Map(), [
      { id: 'a', arrivedAt: 1 },
      { id: 'b', arrivedAt: 2 },
      { id: 'c', arrivedAt: 3 },
    ], 2);
    expect([...stalls.values()].sort()).toEqual([1, 2]);
    expect(stalls.has('c')).toBe(false);
  });
});
