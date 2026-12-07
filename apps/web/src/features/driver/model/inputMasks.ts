/**
 * Маски ввода телефона и госномера. Водитель печатает как привык (8-ка, пробелы, русские буквы),
 * а поле сразу показывает аккуратный вид и подсказывает, всё ли верно.
 */
import { isValidPlate, normalizePhone, normalizePlate, plateRegion, PLATE_FORMATS } from '@tz/shared';

// ───────────────────────────── Телефон ─────────────────────────────

const KZ_NATIONAL_DIGITS = 10;

/**
 * Национальная часть казахстанского номера (после «+7») в виде «701 123 45 67».
 * Вставленный целиком «+7 701…» или «8 701…» тоже понимаем.
 */
export function formatKzNational(raw: string): string {
  let digits = raw.replace(/\D/g, '');
  if (digits.length > KZ_NATIONAL_DIGITS && (digits.startsWith('7') || digits.startsWith('8')))
    digits = digits.slice(1);
  digits = digits.slice(0, KZ_NATIONAL_DIGITS);
  const groups = [digits.slice(0, 3), digits.slice(3, 6), digits.slice(6, 8), digits.slice(8, 10)];
  return groups.filter(Boolean).join(' ');
}

/** Иностранный номер: «+» и до 15 цифр (E.164). */
export function formatForeignPhone(raw: string): string {
  const digits = raw.replace(/\D/g, '').slice(0, 15);
  return `+${digits}`;
}

/** Полный номер для сервера или null, если номер неполный. */
export function phoneForSubmit(value: string, foreign: boolean): string | null {
  if (foreign) return normalizePhone(value);
  const digits = value.replace(/\D/g, '');
  return digits.length === KZ_NATIONAL_DIGITS ? normalizePhone(`+7${digits}`) : null;
}

// ───────────────────────────── Госномер ─────────────────────────────

export type PlateInputStatus = 'empty' | 'typing' | 'invalid' | 'valid';

export interface PlateInputState {
  /** Как хранится: латиница, без пробелов. */
  value: string;
  status: PlateInputStatus;
  /** Код региона (для подсказки «Алматы»). */
  region: string | null;
}

const MAX_PLATE_LENGTH = Math.max(...PLATE_FORMATS.map((format) => format.pattern.length));

function matchesPrefix(value: string, pattern: string): boolean {
  if (value.length > pattern.length) return false;
  for (let i = 0; i < value.length; i++) {
    const isDigit = /\d/.test(value[i]!);
    const expectsLetter = pattern[i] === 'L';
    if (isDigit === expectsLetter) return false;
  }
  return true;
}

/** Номер ещё можно дописать до правильного (ошибку показываем, только если уже точно нельзя). */
function couldBecomeValid(value: string): boolean {
  return PLATE_FORMATS.some(
    (format) => value.length < format.pattern.length && matchesPrefix(value, format.pattern),
  );
}

export function plateInputState(raw: string): PlateInputState {
  const value = normalizePlate(raw).slice(0, MAX_PLATE_LENGTH);
  if (value === '') return { value, status: 'empty', region: null };
  if (isValidPlate(value)) return { value, status: 'valid', region: plateRegion(value) };
  return { value, status: couldBecomeValid(value) ? 'typing' : 'invalid', region: null };
}
