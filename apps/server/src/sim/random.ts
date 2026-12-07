/**
 * Случайность симулятора: только детерминированные потоки (domain/stats), зерно — из даты и ключа.
 * У каждой машины, рейса и сценария свой поток: лишний вызов в одном месте не меняет поведение
 * остальных, и день с той же датой разыгрывается одинаково.
 */
import { MINUTE } from '@tz/shared';
import { createRng, hashSeed, type Rng } from '../domain/stats';

export type { Rng };

/** Независимый поток случайности по составному ключу: rngFor('2026-11-29', 'trip', '245KZA02', 1). */
export function rngFor(...parts: readonly (string | number)[]): Rng {
  return createRng(hashSeed(parts.join('|')));
}

/** Случайная длительность в минутах из [min, max), мс. */
export function randomMinutes(rng: Rng, min: number, max: number): number {
  return Math.round(rng.uniform(min, max) * MINUTE);
}

/** Выбор по весам: [значение, вес][]; веса ≥ 0, хотя бы один > 0. */
export function weightedPick<T>(rng: Rng, options: readonly (readonly [T, number])[]): T {
  const total = options.reduce((sum, [, w]) => sum + w, 0);
  if (!(total > 0)) throw new RangeError('weightedPick: weights must sum to a positive number');
  let r = rng.next() * total;
  for (const [value, weight] of options) {
    r -= weight;
    if (r < 0) return value;
  }
  return options[options.length - 1]![0];
}
