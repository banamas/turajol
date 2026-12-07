/**
 * Поток событий реального времени: GET /api/events?token=… (Server-Sent Events).
 * Кадр: `event: <type>\ndata: <JSON>\n\n`. Персонал получает всё, кроме уведомлений водителей;
 * водитель — только часы, сброс, свои визиты и свои уведомления, а пока его машина на весах —
 * и живой вес этих весов (видит, как растут цифры на табло). Heartbeat-комментарий каждые 15 с
 * держит соединение через прокси и мобильные сети.
 */
import type { ServerEvent } from '@tz/shared';
import type { FastifyInstance } from 'fastify';
import type { ServerResponse } from 'node:http';
import type { EventBus } from '../core/event-bus';
import type { Principal, Services } from '../services';
import { authenticate } from './access';

const HEARTBEAT_MS = 15_000;
/** Клиент не успевает читать — живой вес (по 4 кадра в секунду) пропускаем, важные события — нет. */
const SLOW_CLIENT_BYTES = 1 << 20;
const RETRY_MS = 3_000;

/** Водитель рейса (driverId) по id визита; null — визит неизвестен. */
export type VisitOwner = (visitId: string) => string | null;

/** Что из потока видит этот получатель. ownerOf — чей визит на весах (без него весы водителю не видны). */
export function canSee(principal: Principal, event: ServerEvent, ownerOf?: VisitOwner): boolean {
  if (principal.kind === 'staff') return event.type !== 'notification';
  switch (event.type) {
    case 'clock':
    case 'reset':
      return true;
    case 'visit':
    case 'notification':
      return event.data.driverId === principal.driverId;
    case 'scale':
      // Только весы под его машиной: чужие номера и веса водителю не показываем.
      return event.data.visitId !== null && ownerOf !== undefined && ownerOf(event.data.visitId) === principal.driverId;
    default:
      return false;
  }
}

/** Сколько визитов помнить в кэше «визит → водитель» (весы шлют вес несколько раз в секунду). */
const OWNER_CACHE_SIZE = 256;

export function formatFrame(event: ServerEvent): string {
  return `event: ${event.type}\ndata: ${JSON.stringify(event.data)}\n\n`;
}

export class SseHub {
  private readonly connections = new Set<ServerResponse>();
  private readonly owners = new Map<string, string | null>();
  /** Владелец визита для фильтра весов — с кэшем: без него каждый кадр веса читал бы БД. */
  private readonly ownerOf: VisitOwner = (visitId) => {
    const cached = this.owners.get(visitId);
    if (cached !== undefined) return cached;
    const owner = this.services.visits.find(visitId)?.driverId ?? null;
    if (this.owners.size >= OWNER_CACHE_SIZE) this.owners.clear();
    this.owners.set(visitId, owner);
    return owner;
  };

  constructor(
    private readonly bus: EventBus,
    private readonly services: Services,
  ) {}

  register(app: FastifyInstance): void {
    app.get('/api/events', (request, reply) => {
      const principal = authenticate(this.services, request, true);
      if (!principal) {
        return reply.status(401).send({ error: { code: 'unauthorized', message: 'Token required' } });
      }
      reply.hijack();
      const res = reply.raw;
      res.writeHead(200, {
        'Content-Type': 'text/event-stream; charset=utf-8',
        'Cache-Control': 'no-cache, no-transform',
        Connection: 'keep-alive',
        'X-Accel-Buffering': 'no',
      });
      res.write(`retry: ${RETRY_MS}\n\n`);
      res.write(formatFrame({ type: 'clock', data: this.services.clock.dto() }));
      this.connections.add(res);

      const unsubscribe = this.bus.subscribeClient((event) => {
        if (!canSee(principal, event, this.ownerOf)) return;
        if (event.type === 'scale' && res.writableLength > SLOW_CLIENT_BYTES) return;
        res.write(formatFrame(event));
      });
      const heartbeat = setInterval(() => res.write(': ping\n\n'), HEARTBEAT_MS);
      heartbeat.unref();
      const close = () => {
        clearInterval(heartbeat);
        unsubscribe();
        this.connections.delete(res);
      };
      request.raw.on('close', close);
      res.on('error', close);
      return reply;
    });
  }

  /** Закрыть все потоки (остановка сервера): клиенты переподключатся сами. */
  closeAll(): void {
    for (const res of this.connections) res.end();
    this.connections.clear();
  }

  size(): number {
    return this.connections.size;
  }
}
