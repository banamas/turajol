/**
 * PIN персонала: sha256(pin + соль), hex. Соль своя у каждого сотрудника (из его id),
 * поэтому одинаковые PIN дают разные хеши. Короткий PIN перебирается быстро при утечке БД —
 * поэтому вне демо PIN случайный из 6 цифр (или задан администратором через окружение),
 * а от перебора онлайн защищает пауза после неверных попыток в сервисе авторизации.
 */
import { createHash, randomInt, timingSafeEqual } from 'node:crypto';
import { eq } from 'drizzle-orm';
import type { Db } from './client';
import { staffUsers } from './schema';

const SALT_PREFIX = 'tura-zhol/staff-pin/';
/** Столько цифр принимают форма входа и контракт API (pin ≤ 12 символов). */
const PIN_FORMAT = /^\d{4,12}$/;

export function hashPin(pin: string, userId: string): string {
  return createHash('sha256')
    .update(pin + SALT_PREFIX + userId)
    .digest('hex');
}

/** Сравнение за постоянное время — не подсказываем по таймингу, сколько символов совпало. */
export function verifyPin(pin: string, userId: string, pinHash: string): boolean {
  const expected = Buffer.from(hashPin(pin, userId), 'hex');
  const actual = Buffer.from(pinHash, 'hex');
  return expected.length === actual.length && timingSafeEqual(expected, actual);
}

export function isValidPin(pin: string): boolean {
  return PIN_FORMAT.test(pin);
}

/** Случайный PIN из криптостойкого генератора; ведущие нули допустимы. */
export function generatePin(digits: number): string {
  return randomInt(0, 10 ** digits)
    .toString()
    .padStart(digits, '0');
}

/** Новый PIN сотрудника: в БД попадает только хеш. */
export function savePin(db: Db, userId: string, pin: string): void {
  db.update(staffUsers).set({ pinHash: hashPin(pin, userId) }).where(eq(staffUsers.id, userId)).run();
}
