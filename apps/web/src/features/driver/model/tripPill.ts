/**
 * Плашка статуса над картой — одна строка, которую водитель видит всегда:
 *   в пути — «Приедете 07:42 · успеваете» (зелёный) / «можете не успеть» / «Опаздываете ≈ 15 мин» (янтарный);
 *   на остальных этапах — название этапа и то, что важно именно сейчас («Место 14 · вы 3-й»).
 * Здесь — только выбор состояния; слова подставляет экран (словарь driver.map.pill).
 */
import { MINUTE, type VisitDTO } from '@tz/shared';
import { arrivalVerdict, type ArrivalVerdict } from './arrival';

export type RoadPill =
  | { readonly kind: 'arrive'; readonly at: number; readonly verdict: ArrivalVerdict | null }
  | { readonly kind: 'late'; readonly minutes: number }
  | { readonly kind: 'unknown' };

/** Опоздание округляем до 5 мин вверх: «≈ 15 мин», а не «≈ 13 мин» — точнее прогноз всё равно не знает. */
const LATE_STEP_MIN = 5;

/**
 * Состояние плашки в пути. Опаздывает — прогноз прибытия позже конца окна; сервер ещё даст
 * льготу (graceMin), но водителю честнее сказать «опаздываете» сразу и предложить «Опаздываю».
 */
export function roadPill(eta: Pick<VisitDTO['eta'], 'at' | 'pLate'>, slotEnd: number | null, pLateThreshold: number): RoadPill {
  if (eta.at === null) return { kind: 'unknown' };
  if (slotEnd !== null && eta.at > slotEnd) {
    const minutes = Math.max(LATE_STEP_MIN, Math.ceil((eta.at - slotEnd) / MINUTE / LATE_STEP_MIN) * LATE_STEP_MIN);
    return { kind: 'late', minutes };
  }
  return { kind: 'arrive', at: eta.at, verdict: arrivalVerdict(eta, pLateThreshold) };
}

/** Сколько осталось ехать: км (один знак) и минуты; null — прогноза нет. */
export interface RoadLeft {
  readonly km: number | null;
  readonly minutes: number | null;
}

export function roadLeft(eta: Pick<VisitDTO['eta'], 'at' | 'distanceKm'>, now: number): RoadLeft {
  return {
    km: eta.distanceKm === null ? null : Math.max(0, Math.round(eta.distanceKm * 10) / 10),
    minutes: eta.at === null ? null : Math.max(1, Math.round((eta.at - now) / MINUTE)),
  };
}
