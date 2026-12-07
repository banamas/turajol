/**
 * Ошибки HTTP: всегда { error: { code, message, details? } } с кодом из ERROR_CODES.
 * AppError — как есть; ошибки Fastify (битый JSON, неверный тип тела) — 'validation';
 * всё неожиданное — 'internal' без подробностей наружу (подробности — в логе).
 */
import type { ApiErrorBody, ErrorCode } from '@tz/shared';
import type { FastifyError, FastifyInstance } from 'fastify';
import { ZodError } from 'zod';
import { AppError, isAppError } from '../core/errors';

function body(code: ErrorCode, message: string, details?: unknown): ApiErrorBody {
  return { error: details === undefined ? { code, message } : { code, message, details } };
}

function isFastifyClientError(err: unknown): err is FastifyError {
  return (
    typeof err === 'object' &&
    err !== null &&
    'statusCode' in err &&
    typeof err.statusCode === 'number' &&
    err.statusCode >= 400 &&
    err.statusCode < 500
  );
}

export function registerErrorHandling(app: FastifyInstance): void {
  // Пустое тело с Content-Type: application/json — нормальный POST без параметров, а не ошибка.
  app.removeContentTypeParser('application/json');
  app.addContentTypeParser('application/json', { parseAs: 'string' }, (_request, raw, done) => {
    const text = typeof raw === 'string' ? raw : raw.toString('utf8');
    if (text.trim() === '') {
      done(null, undefined);
      return;
    }
    try {
      done(null, JSON.parse(text));
    } catch {
      done(new AppError('validation', 'Body is not valid JSON'), undefined);
    }
  });

  app.setErrorHandler((err, request, reply) => {
    if (isAppError(err)) {
      if (err.status >= 500) request.log.error({ err }, err.message);
      return reply.status(err.status).send(body(err.code, err.message, err.details));
    }
    if (err instanceof ZodError) {
      // Ответ сервиса не совпал с контрактом — ошибка сервера, а не клиента.
      request.log.error({ issues: err.issues, url: request.url }, 'response does not match the API contract');
      return reply.status(500).send(body('internal', 'Response does not match the API contract'));
    }
    if (isFastifyClientError(err)) {
      const code: ErrorCode = err.statusCode === 404 ? 'not_found' : err.statusCode === 429 ? 'rate_limited' : 'validation';
      return reply.status(err.statusCode ?? 400).send(body(code, err.message));
    }
    request.log.error({ err }, 'unhandled error');
    return reply.status(500).send(body('internal', 'Internal server error'));
  });
}

/** 404 для API — в формате контракта (не-API пути обрабатывает раздача веб-клиента). */
export function apiNotFound(url: string): ApiErrorBody {
  return body('not_found', `Route ${url.split('?')[0]} not found`);
}
