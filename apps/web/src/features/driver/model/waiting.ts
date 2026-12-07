/**
 * Ожидание на стоянке: сколько примерно ждать вызова и сколько топлива сбережёт заглушенный двигатель.
 * Оценка грубая и всегда подаётся со знаком «≈» — точное время вызова решает сервер.
 */
import { MINUTE, type SettingsDTO, type VisitDTO } from '@tz/shared';

/** Холостой ход тяжёлого грузовика ≈ 3 л/ч (AFDC; docs/research/drivers-ux.md, факт 15). */
export const IDLE_LITRES_PER_HOUR = 3;

/** Оценка цены дизельного топлива в РК, ₸/л, — только для подсказки «сэкономите ≈ N ₸». */
export const DIESEL_PRICE_KZT_PER_LITRE = 310;

/** Короче этого ожидания подсказку не показываем: экономия неощутима, а лишний текст отвлекает. */
export const IDLING_NUDGE_MIN_WAIT_MIN = 15;

/**
 * Дольше этого — ночёвка, а не ожидание вызова: «сбережёте 37 л» тогда звучит странно
 * (ночью и в мороз водитель всё равно греется), и подсказку не показываем.
 */
export const IDLING_NUDGE_MAX_WAIT_MIN = 180;

export function shouldNudgeIdling(waitMin: number | null): waitMin is number {
  return waitMin !== null && waitMin >= IDLING_NUDGE_MIN_WAIT_MIN && waitMin <= IDLING_NUDGE_MAX_WAIT_MIN;
}

/** До этого срока говорим «≈ через 25 мин», дальше — время: «≈ 18:45» (так советуют правила показа данных). */
export const RELATIVE_CALL_MAX_MIN = 60;

type WaitSettings = Pick<SettingsDTO, 'callAheadMin' | 'weighMinutes' | 'weighbridgeCount'>;

/**
 * Сколько ещё ждать вызова, мин. Вызывают за callAheadMin до начала окна; если окно уже идёт —
 * по очереди: перед машиной (позиция − 1) машин, каждая занимает два взвешивания на одной из весовых.
 */
export function estimateParkingWaitMin(
  visit: Pick<VisitDTO, 'status' | 'slotStart' | 'queuePosition'>,
  settings: WaitSettings,
  now: number,
): number | null {
  if (visit.status !== 'arrived') return null;
  const untilCallMin =
    visit.slotStart === null ? 0 : (visit.slotStart - settings.callAheadMin * MINUTE - now) / MINUTE;
  const minutesPerTruck = (settings.weighMinutes * 2) / Math.max(1, settings.weighbridgeCount);
  const byQueueMin =
    visit.queuePosition === null ? 0 : Math.max(0, visit.queuePosition - 1) * minutesPerTruck;
  return Math.max(0, Math.round(Math.max(untilCallMin, byQueueMin)));
}

export interface IdlingSavings {
  /** Литры, округлённые до 0,5 л. */
  litres: number;
  /** Тенге, округлённые до 10 ₸. */
  kzt: number;
}

export function idlingSavings(waitMin: number): IdlingSavings {
  const rawLitres = (Math.max(0, waitMin) / 60) * IDLE_LITRES_PER_HOUR;
  const litres = Math.round(rawLitres * 2) / 2;
  const kzt = Math.round((rawLitres * DIESEL_PRICE_KZT_PER_LITRE) / 10) * 10;
  return { litres, kzt };
}
