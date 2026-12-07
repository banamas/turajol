/**
 * Детерминированная случайность для симуляторов: с одинаковым seed демо и тесты
 * воспроизводятся один в один.
 */

/** Возвращает число в [0, 1). */
export type Rng = () => number;

/** Mulberry32 — быстрый 32-битный ГПСЧ, качества достаточно для шума и задержек. */
export function mulberry32(seed: number): Rng {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** FNV-1a: стабильный хэш строки — «характер» маршрута не меняется между запусками. */
export function hashString(text: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

/** Хэш строки, отображённый в [0, 1). */
export function hashUnit(text: string): number {
  return hashString(text) / 4294967296;
}

export function uniform(rng: Rng, min: number, max: number): number {
  return min + (max - min) * rng();
}
