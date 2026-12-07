/**
 * Маршруты вне карты endpoints: файлы для скачивания (CSV смены, выгрузка в 1С), снимки ANPR-камер,
 * сигнал «жив» от камер-вебхуков и проверка здоровья. Ссылки на скачивание и <img> открываются
 * браузером без заголовков — токен принимается и из ?token=.
 */
import type { StaffRole } from '@tz/shared';
import { DAY, SNAPSHOT_ROLES, SNAPSHOT_ROUTE, parseLocalDate, snapshotReadId } from '@tz/shared';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { AppError, notFound } from '../core/errors';
import type { Principal, Services } from '../services';
import { authenticate, authorize, type AccessConfig } from './access';

const DateStr = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const ShiftCsvQuery = z.object({ date: DateStr, shiftId: z.string().optional() });
/** Граница периода: день 'YYYY-MM-DD' (по заводу) или момент в мс. */
const Bound = z.union([DateStr, z.coerce.number().int()]);
/** Период выгрузки: либо смена дня (date + shiftId, как в отчёте), либо явные границы from/to. */
const OneCQuery = z
  .object({
    date: DateStr.optional(),
    shiftId: z.string().optional(),
    from: Bound.optional(),
    to: Bound.optional(),
    format: z.enum(['json', 'xml']).default('json'),
  })
  .refine((q) => q.date !== undefined || (q.from !== undefined && q.to !== undefined), {
    message: 'Pass either date (+ shiftId) or from and to',
  });
const HeartbeatBody = z.object({ cameraId: z.string().min(1) });
const SnapshotParams = z.object({ file: z.string().min(1).max(80) });

function parse<S extends z.ZodType>(schema: S, value: unknown): z.output<S> {
  const parsed = schema.safeParse(value);
  if (!parsed.success) {
    throw new AppError('validation', 'Invalid request', {
      issues: parsed.error.issues.map((i) => ({ path: i.path.join('.'), message: i.message })),
    });
  }
  return parsed.data;
}

export function registerExtraRoutes(app: FastifyInstance, services: Services, access: AccessConfig): void {
  const staffOnly = (request: FastifyRequest) => authorize('staff', authenticate(services, request, true), request, access);

  app.get('/api/health', () => ({ ok: true, now: services.ctx.clock.now() }));

  app.get('/api/reports/shift.csv', (request, reply) => {
    staffOnly(request);
    const q = parse(ShiftCsvQuery, request.query);
    const fileName = `tura-zhol-${q.date}${q.shiftId ? `-${q.shiftId}` : ''}.csv`;
    return reply
      .type('text/csv; charset=utf-8')
      .header('Content-Disposition', `attachment; filename="${fileName}"`)
      .send(services.reports.shiftCsv(q.date, q.shiftId));
  });

  app.get('/api/integration/1c/weighings', (request, reply) => {
    staffOnly(request);
    const q = parse(OneCQuery, request.query);
    const { from, to } = q.date !== undefined ? services.reports.period(q.date, q.shiftId) : explicitPeriod(q.from!, q.to!);
    if (to <= from) throw new AppError('validation', '"to" must be after "from"');
    const file = services.integration.exportWeighings(from, to, q.format);
    return reply
      .type(file.contentType)
      .header('Content-Disposition', `attachment; filename="${file.fileName}"`)
      .send(file.body);
  });

  /** Явные границы: день 'YYYY-MM-DD' включительно («по 29.11» — до конца 29-го) или мс. */
  function explicitPeriod(fromBound: string | number, toBound: string | number): { from: number; to: number } {
    const offset = services.settings.get().utcOffsetMin;
    const from = typeof fromBound === 'number' ? fromBound : parseLocalDate(fromBound, offset);
    const to = typeof toBound === 'number' ? toBound : parseLocalDate(toBound, offset) + DAY;
    return { from, to };
  }

  /**
   * Снимок, присланный ANPR-камерой: /api/snapshots/<readId>.jpg (имя — строго id распознавания).
   * Видят охрана КПП, весовщик (кадр машины на платформе) и диспетчерская — SNAPSHOT_ROLES.
   */
  app.get(SNAPSHOT_ROUTE, (request, reply) => {
    requireRole(authenticate(services, request, true), SNAPSHOT_ROLES);
    const readId = snapshotReadId(parse(SnapshotParams, request.params).file);
    const snapshot = readId === null ? null : services.gate.snapshotFile(readId);
    if (snapshot === null) throw notFound('snapshot');
    return reply
      .type(snapshot.contentType)
      .header('Cache-Control', 'private, max-age=86400, immutable')
      .header('X-Content-Type-Options', 'nosniff')
      .send(snapshot.bytes);
  });

  app.post('/api/hw/heartbeat', (request) => {
    authorize('hardware', null, request, access);
    services.gate.heartbeat(parse(HeartbeatBody, request.body ?? {}).cameraId);
    return { ok: true };
  });
}

function requireRole(principal: Principal | null, roles: readonly StaffRole[]): void {
  if (principal === null) throw new AppError('unauthorized', 'Sign in required');
  if (principal.kind !== 'staff' || !roles.includes(principal.role)) throw new AppError('forbidden', 'Not allowed for this role');
}
