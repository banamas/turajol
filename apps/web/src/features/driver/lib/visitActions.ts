/**
 * Действия водителя по рейсу → вызовы API. Один путь и для нажатия «сейчас», и для отправки
 * из очереди без связи, поэтому ответы приведены к одному виду { visit, decision }.
 */
import { endpoints, type AiDecisionDTO, type VisitDTO } from '@tz/shared';
import { isApiError, type ApiCaller } from '@/lib/api';
import { getPlantNow, liveStore } from '@/lib/store';
import type { QueuedAction } from '../storage/outbox';

export interface ActionResult {
  visit: VisitDTO;
  /** Решение ИИ, если сервер принял его сразу (новое окно после «Опаздываю» / «Починился»). */
  decision: AiDecisionDTO | null;
}

const EMPTY = {} as const;

const plain = (visit: VisitDTO): ActionResult => ({ visit, decision: null });

/**
 * Время нажатия по часам завода. undefined — часы завода ещё неизвестны (открыли без связи):
 * время телефона за заводское не выдаём, пусть сервер возьмёт момент получения.
 */
export function tapPlantTime(): number | undefined {
  return liveStore.getState().clock === null ? undefined : getPlantNow();
}

/**
 * clientAt — время нажатия по часам завода; передаём при отправке из очереди без связи,
 * чтобы выезд и «предупредил заранее» считались по нажатию, а не по возвращению сети.
 * Сейчас его понимают «Я выехал» и «Опаздываю» (остальные действия от времени не зависят).
 */
export async function performAction(
  api: ApiCaller,
  action: QueuedAction,
  clientAt?: number,
): Promise<ActionResult> {
  const params = { id: action.visitId };
  switch (action.kind) {
    case 'depart':
      return plain(await api(endpoints.driverDepart, { params, body: { clientAt } }));
    case 'delay':
      return api(endpoints.driverDelay, { params, body: { minutes: action.minutes, clientAt } });
    case 'breakdown':
      return plain(await api(endpoints.driverBreakdown, { params, body: EMPTY }));
    case 'resume':
      return api(endpoints.driverResume, { params, body: EMPTY });
    case 'ackCall':
      return plain(await api(endpoints.driverAckCall, { params, body: EMPTY }));
    case 'confirm':
      return plain(await api(endpoints.driverConfirm, { params, body: EMPTY }));
    case 'stopCheck':
      return plain(await api(endpoints.driverStopCheck, { params, body: { answer: action.answer } }));
  }
}

/** Ответа не было вовсе (нет сети, таймаут) — действие стоит повторить позже. */
export function isOfflineError(error: unknown): boolean {
  return isApiError(error) && (error.code === 'network' || error.code === 'timeout');
}
