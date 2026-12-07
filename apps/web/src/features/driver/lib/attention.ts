/**
 * Что считать «новым» для числа на вкладке: только то, что ждёт действия водителя. Ход рейса
 * (записан, проехал КПП, взвешен, рейс завершён) он уже видел всплывающей подсказкой или на карте —
 * такие уведомления в число не входят. Просьба по уже закончившемуся рейсу, с истёкшим сроком или
 * та, на которую на этом этапе рейса уже не ответить («заехать раньше», когда машина на заводе), —
 * тоже: ответить на неё нельзя.
 */
import { HOUR, type DriverNotificationDTO, type NotificationKind, type VisitStatus } from '@tz/shared';
import { offerAnswerable, offerDeadline, STOP_CHECK_TTL_MS, stopCheckAnswerable } from '../model/prompts';

/** Уведомления, на которые водителю нужно ответить или что-то сделать. */
export const ACTION_KINDS: ReadonlySet<NotificationKind> = new Set([
  'offer_earlier',
  'called',
  'moved_later',
  'hold',
  'confirm_request',
  'stop_check',
]);

/** Просьба без своего срока теряет смысл через столько. */
export const ACTION_TTL_MS = 3 * HOUR;

/** Рейсы, которые ещё не закончились: id → статус. */
export type LiveVisits = ReadonlyMap<string, VisitStatus>;

/**
 * Ждёт ли уведомление действия водителя прямо сейчас.
 * liveVisits — незаконченные рейсы со статусами (null — список рейсов ещё не загружен: тогда судим
 * только по сроку, чтобы не спрятать настоящую просьбу).
 */
export function needsAction(
  notification: DriverNotificationDTO,
  now: number,
  liveVisits: LiveVisits | null,
): boolean {
  if (notification.read || !ACTION_KINDS.has(notification.kind)) return false;
  const status =
    liveVisits === null || notification.visitId === null ? undefined : liveVisits.get(notification.visitId);
  if (liveVisits !== null && notification.visitId !== null && status === undefined) return false;
  if (notification.kind === 'offer_earlier') {
    // Как и вопрос на экране (model/prompts): после вызова на КПП принять «раньше» уже нельзя.
    if (status !== undefined && !offerAnswerable(status)) return false;
    return offerDeadline(notification) > now;
  }
  if (notification.kind === 'stop_check') {
    if (status !== undefined && !stopCheckAnswerable(status)) return false;
    return now - notification.at <= STOP_CHECK_TTL_MS;
  }
  return now - notification.at <= ACTION_TTL_MS;
}

/** Сколько уведомлений ждут действия. */
export function countNeedingAction(
  notifications: readonly DriverNotificationDTO[],
  now: number,
  liveVisits: LiveVisits | null,
): number {
  return notifications.filter((notification) => needsAction(notification, now, liveVisits)).length;
}
