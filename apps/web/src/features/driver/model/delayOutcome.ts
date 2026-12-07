/**
 * Чем закончилось «Опаздываю» — для листа результата. Сервер отвечает визитом и решением ИИ.
 * Решение бывает принято сразу (applied) или ждёт диспетчера (suggested: режим «предлагать»
 * или исчерпан лимит автопереносов). Пока решение не применено, за водителем прежнее окно —
 * показывать предложенное время как «Новое окно» нельзя: водитель поедет к окну, которого у него нет.
 */
import type { AiDecisionDTO, ReasonCode, VisitDTO } from '@tz/shared';

export type DelayOutcome =
  /** Окно перенесено. reason — причина решения ИИ, если перенос сделал он. */
  | { kind: 'moved'; slotStart: number; reason: ReasonCode | null }
  /** Перенос предложен и ждёт диспетчера — окно пока прежнее. */
  | { kind: 'awaiting'; slotStart: number }
  /** Окно остаётся: водитель успевает в льготу или переносить не понадобилось. */
  | { kind: 'kept'; slotStart: number }
  /** Свободных окон нет — примем в ближайшее свободное время (правило F3). */
  | { kind: 'standby' };

/**
 * slotBefore — окно на момент нажатия. Сравниваем с ним, а не с визитом на экране:
 * ответ сервера уже подставлен в «Мой рейс», и визит на экране — это визит «после».
 */
export function delayOutcome(
  slotBefore: number | null,
  after: VisitDTO,
  decision: AiDecisionDTO | null,
): DelayOutcome {
  const applied = decision?.status === 'applied' ? decision : null;
  if (after.standby || after.slotStart === null || (applied !== null && applied.toSlotStart === null)) {
    return { kind: 'standby' };
  }
  if (after.slotStart !== slotBefore) {
    return { kind: 'moved', slotStart: after.slotStart, reason: applied?.reason ?? null };
  }
  if (decision?.status === 'suggested') return { kind: 'awaiting', slotStart: after.slotStart };
  return { kind: 'kept', slotStart: after.slotStart };
}
