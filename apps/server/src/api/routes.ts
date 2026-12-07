/** Все маршруты контракта: полная карта обработчиков проверяется компилятором (тип EndpointHandlers). */
import { endpoints, type EndpointName } from '@tz/shared';
import type { FastifyInstance } from 'fastify';
import type { Services } from '../services';
import { commonHandlers } from './handlers/common';
import { demoHandlers } from './handlers/demo';
import { driverHandlers } from './handlers/driver';
import { hardwareHandlers } from './handlers/hardware';
import { operationsHandlers } from './handlers/operations';
import { staffHandlers } from './handlers/staff';
import { registerEndpoint, type EndpointHandlers, type RouteDeps } from './route';

export function endpointHandlers(s: Services): EndpointHandlers {
  return {
    ...commonHandlers(s),
    ...driverHandlers(s),
    ...staffHandlers(s),
    ...operationsHandlers(s),
    ...hardwareHandlers(s),
    ...demoHandlers(s),
  };
}

/**
 * Предел тела запроса там, где стандартного 1 МБ Fastify мало. Вебхук ANPR несёт кадр до 3 МБ в
 * base64 (+⅓) — ~4,2 МБ JSON; иначе кадр Full HD/4K отклонялся бы 413 вместе с распознаванием.
 */
const BODY_LIMITS: Partial<Record<EndpointName, number>> = {
  hwAnpr: 5 * 1024 * 1024,
};

export function registerApiRoutes(app: FastifyInstance, deps: RouteDeps): void {
  const handlers = endpointHandlers(deps.services);
  for (const name of Object.keys(endpoints) as EndpointName[]) registerNamed(app, deps, name, handlers);
}

/** Обобщённый K связывает эндпоинт и его обработчик — иначе TypeScript видит только объединения. */
function registerNamed<K extends EndpointName>(app: FastifyInstance, deps: RouteDeps, name: K, handlers: EndpointHandlers): void {
  registerEndpoint(app, deps, endpoints[name], handlers[name], { bodyLimit: BODY_LIMITS[name] });
}
