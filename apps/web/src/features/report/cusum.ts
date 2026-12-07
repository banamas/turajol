/**
 * CUSUM поставщика в таблице отчёта (docs/research/algorithms.md §3.5).
 * Сервер по контракту отдаёт накопление в % от заявленного веса (S·σ·100), а читать его проще в сигмах:
 * тревога — при h = 5σ, сколько бы ни был σ.
 */

/**
 * σ — типичный разброс «накладная − нетто», % от заявленного. Должен совпадать с
 * CUSUM_REFERENCE.sigma на сервере (apps/server/src/services/weight-check.ts, 0,005 = 0,5 %).
 */
export const CUSUM_SIGMA_PCT = 0.5;

/** Порог тревоги, в сигмах: h = 5σ. */
export const CUSUM_ALARM_SIGMAS = 5;

/** Накопление CUSUM из % от заявленного в сигмы. */
export function cusumSigmas(cusumPct: number): number {
  return Math.max(0, cusumPct / CUSUM_SIGMA_PCT);
}

/** Насколько поставщик близок к тревоге: 0..1 (1 — тревога). */
export function cusumAlarmShare(cusumPct: number): number {
  return Math.min(1, cusumSigmas(cusumPct) / CUSUM_ALARM_SIGMAS);
}
