/** Одноразовые коды входа по SMS: один действующий код на телефон. */
import { eq, sql } from 'drizzle-orm';
import type { Db } from '../client';
import { otpCodes } from '../schema';
import type { NewOtpRow, OtpRow } from '../types';

export function get(db: Db, phone: string): OtpRow | null {
  return db.select().from(otpCodes).where(eq(otpCodes.phone, phone)).get() ?? null;
}

/** Новый код заменяет прежний и обнуляет счётчик попыток. */
export function upsert(db: Db, row: NewOtpRow): OtpRow {
  const values = { ...row, attempts: row.attempts ?? 0 };
  return db
    .insert(otpCodes)
    .values(values)
    .onConflictDoUpdate({
      target: otpCodes.phone,
      set: {
        codeHash: values.codeHash,
        expiresAt: values.expiresAt,
        sentAt: values.sentAt,
        attempts: values.attempts,
      },
    })
    .returning()
    .get();
}

/** Атомарно увеличивает число попыток ввода; возвращает новое значение (null — кода нет). */
export function incrementAttempts(db: Db, phone: string): number | null {
  const row = db
    .update(otpCodes)
    .set({ attempts: sql`${otpCodes.attempts} + 1` })
    .where(eq(otpCodes.phone, phone))
    .returning({ attempts: otpCodes.attempts })
    .get();
  return row ? row.attempts : null;
}

export function remove(db: Db, phone: string): void {
  db.delete(otpCodes).where(eq(otpCodes.phone, phone)).run();
}
