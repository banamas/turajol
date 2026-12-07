/**
 * Что весовщику можно записать вручную, пока терминал не фиксирует вес сам (PRODUCT.md W-01, W-05).
 *
 * ИК-луч у края платформы перекрыт — машина стоит не целиком, часть веса на земле: показание табло
 * занижено («ось мимо весов» — известная схема обмана). Поэтому ни показание, ни введённое число не пишем,
 * а водителя просим встать целиком.
 *
 * Но луч, перекрытый дольше BEAM_STUCK_MS, — это уже скорее грязь, снег или неисправный датчик:
 * водитель давно сдвинулся бы. Тогда весы не должны стоять до приезда наладчика — разрешаем ввести вес
 * числом (весовщик сверяет машину глазами и по камере). Показание табло по-прежнему нельзя: при
 * перекрытом луче оно может быть занижено. Такой вес сервер записывает как ручной, диспетчер видит тревогу.
 */
import type { CaptureBlockReason } from '@tz/shared';
import type { ScalePhase } from './scalePhase';

/** Сколько реального времени луч перекрыт под машиной, прежде чем считать датчик подозрительным. */
export const BEAM_STUCK_MS = 120_000;

/** Какое предупреждение показать в окне ручной записи. */
export type ManualCaptureNote = 'warning' | 'edgeBlocked' | 'beamStuck';

export interface ManualCaptureRules {
  /** Можно записать показание табло. */
  live: boolean;
  /** Можно записать введённое число. */
  typed: boolean;
  note: ManualCaptureNote;
}

/**
 * block — почему терминал не записывает вес (ScaleStateDTO.captureBlock);
 * beamStuck — луч перекрыт под машиной дольше BEAM_STUCK_MS (usePlatformEdge).
 */
export function manualCaptureRules(block: CaptureBlockReason | null, beamStuck: boolean): ManualCaptureRules {
  if (block !== 'beam_blocked') return { live: true, typed: true, note: 'warning' };
  return beamStuck
    ? { live: false, typed: true, note: 'beamStuck' }
    : { live: false, typed: false, note: 'edgeBlocked' };
}

/** Кнопка «Записать вручную…» выключена, пока машина стоит не целиком, — если луч не завис. */
export function manualButtonBlocked(phase: ScalePhase, beamStuck: boolean): boolean {
  return phase === 'edge' && !beamStuck;
}
