/** Вебхуки оборудования: входящие SMS (модем, провайдер, эмулятор кнопочного телефона) и ANPR-камеры. */
import type { Services } from '../../services';
import type { EndpointHandlers } from '../route';

export function hardwareHandlers(s: Services) {
  return {
    smsInbound: ({ body }) => s.smsCommands.inbound(body.phone, body.text),
    hwAnpr: ({ body }) => ({ read: s.gate.ingestAnpr(body) }),
  } satisfies Partial<EndpointHandlers>;
}
