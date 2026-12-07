/**
 * Регистрация маршрутов по контракту @tz/shared/api: метод и путь из endpoints, zod-разбор
 * тела и строки запроса (ошибка → AppError 'validation'), проверка доступа, типизированный
 * обработчик. Обработчики тонкие: разобрать вход → вызвать сервис → вернуть DTO.
 */
import type { EndpointName, Endpoint, Endpoints, ResOf } from '@tz/shared';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { z } from 'zod';
import { AppError } from '../core/errors';
import type { Actor, Principal, Services } from '../services';
import { actorOf, authenticate, authorize, type AccessConfig } from './access';

/** Имена параметров пути: '/api/visits/:id/move' → 'id'. */
type PathParamNames<P extends string> = P extends `${string}:${infer Name}/${infer Rest}`
  ? Name | PathParamNames<`/${Rest}`>
  : P extends `${string}:${infer Name}`
    ? Name
    : never;

type Parsed<S> = S extends z.ZodType ? z.output<S> : undefined;

export interface HandlerContext<E extends Endpoint> {
  readonly params: Readonly<Record<PathParamNames<E['path']>, string>>;
  readonly query: Parsed<E['query']>;
  readonly body: Parsed<E['body']>;
  readonly principal: Principal | null;
  /** Исполнитель для журнала: водитель, сотрудник или система (оборудование, демо-пульт). */
  readonly actor: Actor;
  readonly request: FastifyRequest;
}

export type Handler<E extends Endpoint> = (ctx: HandlerContext<E>) => ResOf<E> | Promise<ResOf<E>>;

/** Обработчик на каждый эндпоинт контракта: пропуск одного — ошибка компиляции. */
export type EndpointHandlers = { [K in EndpointName]: Handler<Endpoints[K]> };

export interface RouteDeps {
  readonly services: Services;
  readonly access: AccessConfig;
  /** Проверять ответы схемой контракта (тесты и разработка): расхождение — 500 сразу, а не баг на клиенте. */
  readonly validateResponses: boolean;
}

export interface EndpointOptions {
  /** Предел тела запроса, байт; по умолчанию — общий предел сервера (1 МБ). */
  readonly bodyLimit?: number;
}

export function registerEndpoint<E extends Endpoint>(
  app: FastifyInstance,
  deps: RouteDeps,
  endpoint: E,
  handler: Handler<E>,
  options: EndpointOptions = {},
): void {
  app.route({
    method: endpoint.method,
    url: endpoint.path,
    ...(options.bodyLimit === undefined ? {} : { bodyLimit: options.bodyLimit }),
    handler: async (request) => {
      const principal = authenticate(deps.services, request, false);
      authorize(endpoint.access, principal, request, deps.access);
      const result = await handler({
        params: pathParams<E>(request),
        query: parseInput<E['query']>(endpoint.query, request.query, 'query'),
        body: parseInput<E['body']>(endpoint.body, request.body ?? {}, 'body'),
        principal,
        actor: actorOf(principal),
        request,
      });
      return deps.validateResponses ? endpoint.res.parse(result) : result;
    },
  });
}

/**
 * Разбор входа схемой эндпоинта. Приведение типа здесь единственное и безопасное: результат
 * получен из той же схемы, что задаёт тип Parsed<S>, — TypeScript лишь не умеет связать их сам.
 */
function parseInput<S extends z.ZodType | undefined>(schema: S, value: unknown, where: 'query' | 'body'): Parsed<S> {
  if (schema === undefined) return undefined as Parsed<S>;
  const parsed = schema.safeParse(value);
  if (!parsed.success) {
    throw new AppError('validation', `Invalid ${where}`, {
      issues: parsed.error.issues.map((i) => ({ path: i.path.join('.'), message: i.message })),
    });
  }
  return parsed.data as Parsed<S>;
}

/** Fastify отдаёт параметры пути строками по шаблону маршрута — имена совпадают с контрактом по построению. */
function pathParams<E extends Endpoint>(request: FastifyRequest): HandlerContext<E>['params'] {
  const params = request.params;
  if (typeof params !== 'object' || params === null) return {} as HandlerContext<E>['params'];
  return params as HandlerContext<E>['params'];
}
