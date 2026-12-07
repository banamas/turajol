/** Приложение водителя: профиль, машины, запись и все действия по своему рейсу. */
import type { Services } from '../../services';
import type { EndpointHandlers } from '../route';
import { driverIdOf } from './principal';

export function driverHandlers(s: Services) {
  const d = s.driver;
  return {
    driverUpdateProfile: ({ principal, body }) => d.updateProfile(driverIdOf(principal), body),
    driverVehicles: ({ principal }) => d.vehicles(driverIdOf(principal)),
    driverAddVehicle: ({ principal, body }) => d.addVehicle(driverIdOf(principal), body),
    driverWaybills: ({ principal, query }) => d.waybills(driverIdOf(principal), query.plate),
    driverBook: ({ principal, body, actor }) => d.book(driverIdOf(principal), body, actor),
    driverCurrent: ({ principal }) => d.current(driverIdOf(principal)),
    driverHistory: ({ principal }) => d.history(driverIdOf(principal)),
    driverDepart: ({ params, body, actor }) => d.depart(params.id, actor, body.clientAt),
    driverLocation: ({ params, body, actor }) => d.location(params.id, body, actor),
    driverDelay: ({ params, body, actor }) => d.delay(params.id, body.minutes, actor, body.clientAt),
    driverBreakdown: ({ params, actor }) => d.breakdown(params.id, actor),
    driverResume: ({ params, actor }) => d.resume(params.id, actor),
    driverAckCall: ({ params, actor }) => d.ackCall(params.id, actor),
    driverConfirm: ({ params, actor }) => d.confirm(params.id, actor),
    driverOfferRespond: ({ params, body, actor }) => d.offerRespond(params.id, body.decisionId, body.accept, actor),
    driverStopCheck: ({ params, body, actor }) => d.stopCheck(params.id, body.answer, actor),
    driverDisputeWeight: ({ params, body, actor }) => d.disputeWeight(params.id, body.comment ?? null, actor),
    driverReschedule: ({ params, body, actor }) => d.reschedule(params.id, body.slotStart, actor),
    driverCancel: ({ params, body, actor }) => d.cancel(params.id, body.reason ?? null, actor),
    driverNotifications: ({ principal }) => d.notificationsOf(driverIdOf(principal)),
    driverReadNotifications: ({ principal, body }) => {
      d.readNotifications(driverIdOf(principal), body.ids);
      return { ok: true as const };
    },
  } satisfies Partial<EndpointHandlers>;
}
