/**
 * Вопросы, которые система задаёт водителю сама: «Можно заехать раньше — заедете?» и
 * «Машина стоит — всё в порядке?». Вопрос считается открытым, пока его уведомление не прочитано:
 * ответ водителя помечает уведомление прочитанным, и вопрос исчезает на всех его устройствах.
 */
import { MINUTE, type DriverNotificationDTO, type VisitDTO, type VisitStatus } from '@tz/shared';

/** Сколько ждать ответа на «заехать раньше», если сервер не прислал срок (domain/params.ts: offerResponseMin). */
export const OFFER_FALLBACK_RESPONSE_MS = 5 * MINUTE;

/** Вопрос «машина стоит» старше этого уже неактуален: водитель давно мог поехать дальше. */
export const STOP_CHECK_TTL_MS = 30 * MINUTE;

export interface OfferPrompt {
  kind: 'offer';
  notification: DriverNotificationDTO;
  decisionId: string;
  toSlotStart: number;
  expiresAt: number;
}

export interface StopCheckPrompt {
  kind: 'stop_check';
  notification: DriverNotificationDTO;
}

export type DriverPrompt = OfferPrompt | StopCheckPrompt;

function newestFirst(a: DriverNotificationDTO, b: DriverNotificationDTO): number {
  return b.at - a.at;
}

/**
 * «Заехать раньше» ещё можно принять: машина до КПП и её пока не вызвали. Вызвали на КПП — машину
 * уже обслуживают, предложение поверх вызова только сбивает; за КПП — оно и вовсе не к месту.
 */
export function offerAnswerable(status: VisitStatus): boolean {
  return status === 'booked' || status === 'en_route' || status === 'arrived';
}

/** «Машина стоит — всё в порядке?» имеет смысл только по дороге на завод (или до выезда). */
export function stopCheckAnswerable(status: VisitStatus): boolean {
  return status === 'booked' || status === 'en_route';
}

/** До какого момента ждём ответа на «заехать раньше»: срок с сервера, без него — запасной. */
export function offerDeadline(notification: DriverNotificationDTO): number {
  const { expiresAt } = notification.params;
  return typeof expiresAt === 'number' ? expiresAt : notification.at + OFFER_FALLBACK_RESPONSE_MS;
}

function offerPrompt(notification: DriverNotificationDTO, now: number): OfferPrompt | null {
  const { decisionId, toSlotStart } = notification.params;
  if (typeof decisionId !== 'string' || typeof toSlotStart !== 'number') return null;
  const deadline = offerDeadline(notification);
  if (deadline <= now) return null;
  return { kind: 'offer', notification, decisionId, toSlotStart, expiresAt: deadline };
}

/** Открытый вопрос по текущему рейсу; предложение «раньше» важнее — у него есть срок. */
export function pickPrompt(
  notifications: readonly DriverNotificationDTO[],
  visit: VisitDTO,
  now: number,
): DriverPrompt | null {
  // Вызвали на КПП — машину уже обслуживают: «заехать раньше» поверх вызова только сбивает.
  if (!offerAnswerable(visit.status)) return null;
  const open = notifications.filter((n) => !n.read && n.visitId === visit.id).sort(newestFirst);
  for (const notification of open) {
    if (notification.kind !== 'offer_earlier') continue;
    const prompt = offerPrompt(notification, now);
    if (prompt) return prompt;
  }
  const stopCheck = open.find((n) => n.kind === 'stop_check' && now - n.at <= STOP_CHECK_TTL_MS);
  if (stopCheck && stopCheckAnswerable(visit.status)) {
    return { kind: 'stop_check', notification: stopCheck };
  }
  return null;
}
