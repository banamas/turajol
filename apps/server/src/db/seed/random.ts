/**
 * Детерминированная случайность для сида: один и тот же мир при каждом сбросе демо.
 * mulberry32 — маленький быстрый 32-битный генератор; качества достаточно для правдоподобных данных.
 * (Своя копия: домен пишется параллельно, а db/ не должен от него зависеть.)
 */

/** FNV-1a: строковое имя потока → 32-битное зерно. Разные потоки не влияют друг на друга. */
export function hashSeed(name: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < name.length; i++) {
    h ^= name.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const ID_ALPHABET = '0123456789abcdefghijklmnopqrstuvwxyz';

export class Rng {
  private readonly next: () => number;

  constructor(streamName: string) {
    this.next = mulberry32(hashSeed(streamName));
  }

  /** [0, 1) */
  float(): number {
    return this.next();
  }

  /** [min, max) */
  between(min: number, max: number): number {
    return min + (max - min) * this.next();
  }

  /** Целое из [min, max] включительно. */
  int(min: number, max: number): number {
    return min + Math.floor(this.next() * (max - min + 1));
  }

  chance(p: number): boolean {
    return this.next() < p;
  }

  pick<T>(items: readonly T[]): T {
    if (items.length === 0) throw new Error('Rng.pick: empty list');
    return items[Math.floor(this.next() * items.length)]!;
  }

  /** Индекс по весам (веса ≥ 0, хотя бы один > 0). */
  weightedIndex(weights: readonly number[]): number {
    const total = weights.reduce((s, w) => s + w, 0);
    if (!(total > 0)) throw new Error('Rng.weightedIndex: weights must sum to a positive number');
    let r = this.next() * total;
    for (let i = 0; i < weights.length; i++) {
      r -= weights[i]!;
      if (r < 0) return i;
    }
    return weights.length - 1;
  }

  /** Стандартное нормальное (Бокс — Мюллер). */
  normal(): number {
    const u = Math.max(this.next(), Number.EPSILON);
    const v = this.next();
    return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
  }

  /** Строка из алфавита заданной длины. */
  string(length: number, alphabet: string = ID_ALPHABET): string {
    let out = '';
    for (let i = 0; i < length; i++) out += alphabet[Math.floor(this.next() * alphabet.length)];
    return out;
  }

  shuffle<T>(items: readonly T[]): T[] {
    const out = [...items];
    for (let i = out.length - 1; i > 0; i--) {
      const j = Math.floor(this.next() * (i + 1));
      [out[i], out[j]] = [out[j]!, out[i]!];
    }
    return out;
  }
}

/**
 * Генератор уникальных значений: повторяет попытку, пока не получит новое.
 * Нужен для id, кодов пропуска и госномеров — коллизии маловероятны, но не невозможны.
 */
export class UniqueGen {
  private readonly seen = new Set<string>();

  constructor(private readonly make: () => string) {}

  next(): string {
    for (let attempt = 0; attempt < 1000; attempt++) {
      const value = this.make();
      if (!this.seen.has(value)) {
        this.seen.add(value);
        return value;
      }
    }
    throw new Error('UniqueGen: value space exhausted');
  }
}
