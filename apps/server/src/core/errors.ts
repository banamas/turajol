/**
 * Ошибки приложения. Сервисы бросают AppError с кодом из контракта (@tz/shared ERROR_CODES);
 * HTTP-слой превращает их в { error: { code, message, details } } с нужным статусом.
 * Сообщение — для логов/разработчика; клиент показывает перевод по коду.
 */
import type { ErrorCode } from '@tz/shared';

const STATUS: Record<ErrorCode, number> = {
  validation: 400,
  invalid_plate: 400,
  invalid_phone: 400,
  invalid_code: 400,
  unauthorized: 401,
  forbidden: 403,
  demo_only: 403,
  not_found: 404,
  conflict: 409,
  slot_full: 409,
  invalid_transition: 409,
  rate_limited: 429,
  internal: 500,
};

export class AppError extends Error {
  readonly status: number;
  constructor(
    readonly code: ErrorCode,
    message: string,
    readonly details?: unknown,
  ) {
    super(message);
    this.name = 'AppError';
    this.status = STATUS[code];
  }
}

export const notFound = (what: string, id?: string) =>
  new AppError('not_found', id ? `${what} ${id} not found` : `${what} not found`);

export const conflict = (message: string, details?: unknown) => new AppError('conflict', message, details);

export const forbidden = (message = 'Forbidden') => new AppError('forbidden', message);

export const invalidTransition = (from: string, to: string) =>
  new AppError('invalid_transition', `Cannot move visit from ${from} to ${to}`, { from, to });

export function isAppError(err: unknown): err is AppError {
  return err instanceof AppError;
}
