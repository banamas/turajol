/** Общие маршруты: стартовые данные, «кто я», вход водителя и персонала, окна записи. */
import type { Services } from '../../services';
import type { EndpointHandlers } from '../route';
import { requirePrincipal } from './principal';

export function commonHandlers(s: Services) {
  return {
    bootstrap: () => s.bootstrap.bootstrap(),
    me: ({ principal }) => s.auth.me(requirePrincipal(principal)),
    authRequestCode: ({ body }) => s.auth.requestCode(body.phone),
    authVerify: ({ body }) => s.auth.verifyCode(body),
    authStaff: ({ body, request }) => s.auth.staffLogin(body.role, body.pin, request.ip),
    slots: ({ query, principal }) => s.booking.slots(query, principal?.kind === 'driver' ? principal.driverId : null),
  } satisfies Partial<EndpointHandlers>;
}
