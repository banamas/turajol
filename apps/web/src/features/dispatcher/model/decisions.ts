/**
 * Решения ИИ: журнал по рейсу, можно ли отменить, ждёт ли решения диспетчера.
 */
import { FINAL_STATUSES, isPreGateStatus, type AiDecisionDTO, type VisitStatus } from '@tz/shared';

const newestFirst = (a: AiDecisionDTO, b: AiDecisionDTO) => b.at - a.at || b.id.localeCompare(a.id);

/**
 * Решения по одному рейсу для его карточки, свежие сверху.
 *
 * Карточка грузит журнал из GET /api/visits/:id, но этот запрос обновляется только на события визита,
 * а «Отклонить» и новые предложения ИИ визит не меняют. Снимок же перезапрашивается на каждое
 * событие ai_decision, поэтому при совпадении id верим снимку, а решения, которых нет в карточке, добавляем.
 */
export function visitDecisions(
  visitId: string,
  fromDetail: readonly AiDecisionDTO[] | undefined,
  fromSnapshot: readonly AiDecisionDTO[],
): AiDecisionDTO[] {
  const byId = new Map<string, AiDecisionDTO>();
  for (const decision of fromDetail ?? []) byId.set(decision.id, decision);
  for (const decision of fromSnapshot) if (decision.visitId === visitId) byId.set(decision.id, decision);
  return [...byId.values()].sort(newestFirst);
}

/**
 * Можно ли отменить применённое решение. Правила те же, что у сервера (plan-actions.revert),
 * чтобы «Отменить» не обещала того, что сервер отклонит или молча не сделает:
 * - неявку не отменяют — нужна новая запись;
 * - вызов на КПП — только пока машина ещё «вызвана»: проехала КПП — возвращать на стоянку некого;
 * - перенос, освобождение окна, приоритет по опозданию — пока машина не проехала КПП (окно уже не вернуть);
 * - приоритет по дефициту сырья — пока рейс не завершён.
 * Статус рейса неизвестен (его нет в снимке) — решает сервер.
 */
export function canRevert(decision: AiDecisionDTO, visitStatus: VisitStatus | undefined): boolean {
  if (decision.status !== 'applied' || decision.kind === 'no_show') return false;
  if (visitStatus === undefined) return true;
  if (decision.kind === 'call') return visitStatus === 'called';
  if (decision.kind === 'priority' && decision.reason === 'material_urgent') return !FINAL_STATUSES.includes(visitStatus);
  return isPreGateStatus(visitStatus);
}

export function needsDecision(decision: AiDecisionDTO): boolean {
  return decision.status === 'suggested';
}

