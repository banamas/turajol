import { randomBytes } from 'node:crypto';

const ALPHABET = '0123456789abcdefghijklmnopqrstuvwxyz';
/** Без 0/O, 1/I/L — чтобы код пропуска можно было продиктовать по телефону. */
const PASS_ALPHABET = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';

function randomString(len: number, alphabet: string): string {
  const bytes = randomBytes(len);
  let out = '';
  for (let i = 0; i < len; i++) out += alphabet[bytes[i]! % alphabet.length];
  return out;
}

/** «vis_k3j9x0a2m1qp» */
export function newId(prefix: string): string {
  return `${prefix}_${randomString(12, ALPHABET)}`;
}

/** Код пропуска для QR: «TZ-7KQ4-M9XP». */
export function newPassCode(): string {
  return `TZ-${randomString(4, PASS_ALPHABET)}-${randomString(4, PASS_ALPHABET)}`;
}

/** Номер рейса для людей: 142 → «ТЖ-0142». */
export function visitNumber(seq: number): string {
  return `ТЖ-${String(seq).padStart(4, '0')}`;
}

/** Одноразовый цифровой код для входа по SMS. */
export function newOtp(digits = 4): string {
  const bytes = randomBytes(digits);
  let out = '';
  for (let i = 0; i < digits; i++) out += String(bytes[i]! % 10);
  return out;
}
