/**
 * HTTP-приложение (Fastify) поверх готовых сервисов. Отдельно от main.ts, чтобы тесты
 * поднимали его на in-memory SQLite и обращались через app.inject() без сети.
 */
import cors from '@fastify/cors';
import Fastify, { LogController, type FastifyBaseLogger, type FastifyInstance } from 'fastify';
import { registerErrorHandling } from './api/errors';
import { registerExtraRoutes } from './api/extra-routes';
import { registerApiRoutes } from './api/routes';
import { SseHub } from './api/sse';
import { registerWebClient } from './api/static';
import type { EventBus } from './core/event-bus';
import type { Services } from './services';
import { demoShortcuts } from './services/context';

export interface AppConfig {
  readonly demo: boolean;
  readonly hardwareKey: string;
  /** Собранный веб-клиент; null или нет папки — сервер отдаёт только API. */
  readonly webDist: string | null;
  /** Разрешить запросы с другого origin (Vite dev-сервер на :5173). */
  readonly cors: boolean;
}

export interface AppDeps {
  readonly services: Services;
  readonly bus: EventBus;
  readonly config: AppConfig;
  /** Логгер pino; false — без логов (тесты). */
  readonly logger: FastifyBaseLogger | false;
  /** Проверять ответы схемами контракта (в тестах — да). */
  readonly validateResponses?: boolean;
}

export interface App {
  readonly server: FastifyInstance;
  readonly sse: SseHub;
}

export async function buildApp(deps: AppDeps): Promise<App> {
  // forceCloseConnections: при остановке не ждём простаивающие keep-alive соединения — клиенты переподключатся.
  const server = deps.logger
    ? Fastify({
        loggerInstance: deps.logger,
        logController: new LogController({ disableRequestLogging: true }),
        forceCloseConnections: true,
      })
    : Fastify({ logger: false, forceCloseConnections: true });
  registerErrorHandling(server);
  if (deps.config.cors) await server.register(cors, { origin: true });

  const access = {
    demo: deps.config.demo,
    hardwareKey: deps.config.hardwareKey,
    // Режим показа: пульт модели завода — только администратору (рабочие места могут быть открыты без PIN).
    demoAdminOnly: !demoShortcuts(deps.services.ctx),
  };
  registerApiRoutes(server, {
    services: deps.services,
    access,
    validateResponses: deps.validateResponses ?? false,
  });
  registerExtraRoutes(server, deps.services, access);
  const sse = new SseHub(deps.bus, deps.services);
  sse.register(server);
  // Потоки SSE бесконечны: закрываем их до остановки, иначе close() ждёт, пока уйдут клиенты.
  server.addHook('preClose', (done) => {
    sse.closeAll();
    done();
  });
  await registerWebClient(server, deps.config.webDist);

  if (deps.logger) logRequests(server);
  return { server, sse };
}

/** Короткий лог запросов к API: метод, путь, статус, время. Живой вес и SSE не логируем. */
function logRequests(server: FastifyInstance): void {
  server.addHook('onResponse', (request, reply, done) => {
    if (request.url.startsWith('/api/') && !request.url.startsWith('/api/events')) {
      const level = reply.statusCode >= 500 ? 'error' : reply.statusCode >= 400 ? 'warn' : 'debug';
      request.log[level](
        { method: request.method, url: request.url.split('?')[0], status: reply.statusCode, ms: Math.round(reply.elapsedTime) },
        'request',
      );
    }
    done();
  });
}
