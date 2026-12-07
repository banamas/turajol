/**
 * «Когда приеду» для водителя: прогноз сервера (P10–P90) превращаем в понятный диапазон
 * «09:25–09:40», округлённый до 5 минут наружу, — точная минута создаёт ложную точность.
 * Если диапазон схлопнулся в одну точку, показываем «≈ 09:30», а не «09:30–09:30».
 */
import { MINUTE, type VisitDTO } from '@tz/shared';

/** Шаг округления прогноза прибытия. */
export const ARRIVAL_ROUND_MS = 5 * MINUTE;

export type ArrivalRange = { kind: 'range'; from: number; to: number } | { kind: 'point'; at: number };

export function arrivalRange(p10At: number, p90At: number): ArrivalRange {
  const low = Math.min(p10At, p90At);
  const high = Math.max(p10At, p90At);
  const from = Math.floor(low / ARRIVAL_ROUND_MS) * ARRIVAL_ROUND_MS;
  const to = Math.ceil(high / ARRIVAL_ROUND_MS) * ARRIVAL_ROUND_MS;
  return from === to ? { kind: 'point', at: from } : { kind: 'range', from, to };
}

/** Успевает ли водитель к окну — по мнению сервера (вероятность опоздания и порог из настроек). */
export type ArrivalVerdict = 'on_time' | 'late_risk';

export function arrivalVerdict(
  eta: Pick<VisitDTO['eta'], 'pLate'>,
  pLateThreshold: number,
): ArrivalVerdict | null {
  if (eta.pLate === null) return null;
  return eta.pLate >= pLateThreshold ? 'late_risk' : 'on_time';
}
