/**
 * Ошибки адаптеров. Наследуют AppError с кодом 'internal': если такая ошибка дойдёт до HTTP,
 * клиент получит обычный ответ 500, а в логах будет видно, какое устройство подвело.
 * `retryable` — подсказка сервису: имеет ли смысл повторить позже (сеть, тайм-аут)
 * или ошибка постоянная (неверная настройка, отказ провайдера).
 */
import { AppError } from '../core/errors';

export interface AdapterErrorOptions {
  cause?: unknown;
  details?: Record<string, unknown>;
}

export class AdapterError extends AppError {
  constructor(
    readonly adapter: string,
    message: string,
    readonly retryable: boolean,
    options: AdapterErrorOptions = {},
  ) {
    super('internal', message, { adapter, ...options.details });
    this.name = new.target.name;
    if (options.cause !== undefined) this.cause = options.cause;
  }
}

export function isRetryableAdapterError(err: unknown): boolean {
  return err instanceof AdapterError && err.retryable;
}

/** Текст ошибки для логов и вложенных сообщений, без потери информации о не-Error значениях. */
export function describeError(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}
