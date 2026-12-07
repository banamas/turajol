/** Диспетчер и руководитель: дашборд, рейсы, тревоги, решения ИИ, склад, настройки, отчёты, SMS. */
import type { Services } from '../../services';
import type { EndpointHandlers } from '../route';

export function staffHandlers(s: Services) {
  return {
    snapshot: () => s.reports.snapshot(),
    visitsList: ({ query }) => s.dispatch.list(query),
    visitDetail: ({ params }) => s.dispatch.detail(params.id),
    visitCreate: ({ body, actor }) => s.dispatch.create(body, actor),
    visitMove: ({ params, body, actor }) => s.dispatch.move(params.id, body.slotStart, actor),
    visitCall: ({ params, actor }) => s.dispatch.call(params.id, actor),
    visitRecall: ({ params, actor }) => s.dispatch.recall(params.id, actor),
    visitQueueMove: ({ params, body, actor }) => s.dispatch.queueMove(params.id, body.move, actor),
    queueReset: ({ actor }) => s.dispatch.queueReset(actor),
    visitHold: ({ params, body, actor }) => s.dispatch.hold(params.id, body.reason, actor),
    visitRelease: ({ params, actor }) => s.dispatch.release(params.id, actor),
    visitCancel: ({ params, body, actor }) => s.dispatch.cancel(params.id, body.reason ?? null, actor),
    visitProcessingDone: ({ params, actor }) => s.dispatch.processingDone(params.id, actor),
    alerts: ({ query }) => s.alerts.list(query.status ?? 'open'),
    alertAck: ({ params, actor }) => s.alerts.ack(params.id, actor),
    alertResolve: ({ params, actor }) => s.alerts.resolve(params.id, actor),
    decisions: () => s.decisions.list(),
    decisionApply: ({ params, actor }) => s.planner.applyDecision(params.id, actor),
    decisionReject: ({ params, actor }) => s.planner.rejectDecision(params.id, actor),
    decisionRevert: ({ params, actor }) => s.planner.revertDecision(params.id, actor),
    stockForecast: () => s.stock.forecasts(),
    settingsGet: () => s.settings.get(),
    settingsPatch: ({ body }) => s.settings.patch(body),
    reportShift: ({ query }) => s.reports.shift(query.date, query.shiftId),
    integrationStatus: () => s.integration.status(),
    smsList: ({ query }) => s.sms.list(query.phone),
  } satisfies Partial<EndpointHandlers>;
}
