/**
 * Сравнение прочитанного номера с записанным для охранника (PRODUCT.md G-02):
 * отличающиеся символы подсвечиваются, чтобы сверка заняла секунду, а не десять.
 */
import { formatPlate, levenshtein, normalizePlate } from '@tz/shared';

export interface PlateChar {
  char: string;
  /** Символ отличается от прочитанного камерой. */
  differs: boolean;
}

/**
 * Символы записанного номера (в виде показа, с пробелами) с отметкой отличий от прочитанного.
 * Отличия по позициям считаем только при равной длине; иначе подсвечивать нечего — длины разные.
 */
export function diffPlates(read: string, expected: string): PlateChar[] {
  const a = normalizePlate(read);
  const b = normalizePlate(expected);
  const comparable = a.length === b.length;
  let index = 0;
  return [...formatPlate(b)].map((char) => {
    if (char === ' ') return { char, differs: false };
    const differs = comparable && a[index] !== char;
    index += 1;
    return { char, differs };
  });
}

export interface PlateCandidateMatch<T> {
  item: T;
  distance: number;
}

/** Ближайшие по написанию номера (для ручного выбора машины охранником). */
export function closestPlates<T>(
  read: string,
  items: readonly T[],
  plateOf: (item: T) => string,
  { maxDistance, limit }: { maxDistance: number; limit: number },
): PlateCandidateMatch<T>[] {
  const target = normalizePlate(read);
  return items
    .map((item) => ({ item, distance: levenshtein(target, normalizePlate(plateOf(item))) }))
    .filter((match) => match.distance <= maxDistance)
    .sort((x, y) => x.distance - y.distance)
    .slice(0, limit);
}
