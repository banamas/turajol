/**
 * БИН (12 цифр) с правильной контрольной цифрой — чтобы демо-справочник проходил ту же
 * проверку, что и реальные контрагенты из 1С.
 * Алгоритм: сумма a_i·i (i = 1..11) mod 11; если 10 — веса 3,4,…,11,1,2; если снова 10 — номер недопустим.
 */
import type { Rng } from './random';

const WEIGHTS_1 = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11];
const WEIGHTS_2 = [3, 4, 5, 6, 7, 8, 9, 10, 11, 1, 2];

function weightedMod11(digits: readonly number[], weights: readonly number[]): number {
  return digits.reduce((sum, d, i) => sum + d * weights[i]!, 0) % 11;
}

/** Контрольная цифра для первых 11 цифр; null — такой номер выдать нельзя. */
export function binCheckDigit(first11: string): number | null {
  if (!/^\d{11}$/.test(first11)) throw new Error(`Expected 11 digits, got "${first11}"`);
  const digits = [...first11].map(Number);
  const first = weightedMod11(digits, WEIGHTS_1);
  if (first !== 10) return first;
  const second = weightedMod11(digits, WEIGHTS_2);
  return second === 10 ? null : second;
}

export function isValidBin(bin: string): boolean {
  return /^\d{12}$/.test(bin) && binCheckDigit(bin.slice(0, 11)) === Number(bin[11]);
}

/** БИН юрлица-резидента: ГГММ регистрации, «40» (резидент, головная организация), порядковый номер. */
export function makeBin(rng: Rng): string {
  for (;;) {
    const yy = String(rng.int(3, 19)).padStart(2, '0');
    const mm = String(rng.int(1, 12)).padStart(2, '0');
    const serial = String(rng.int(0, 99_999)).padStart(5, '0');
    const first11 = `${yy}${mm}40${serial}`;
    const check = binCheckDigit(first11);
    if (check !== null) return `${first11}${check}`;
  }
}
