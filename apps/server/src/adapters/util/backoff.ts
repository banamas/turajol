import type { Rng } from './random';

export interface BackoffOptions {
  initialMs: number;
  maxMs: number;
  factor: number;
  /** Доля разброса 0..1: после сбоя питания десяток устройств не переподключается в одну миллисекунду. */
  jitter: number;
}

export const DEFAULT_BACKOFF: BackoffOptions = { initialMs: 500, maxMs: 30_000, factor: 2, jitter: 0.2 };

/** Задержка перед повторной попыткой номер attempt (0 — первая повторная). */
export function backoffDelayMs(attempt: number, options: BackoffOptions, rng: Rng): number {
  const base = Math.min(options.maxMs, options.initialMs * options.factor ** attempt);
  const spread = base * options.jitter;
  return Math.max(0, Math.round(base - spread + rng() * 2 * spread));
}

export function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
