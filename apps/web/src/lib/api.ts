/**
 * Типобезопасный вызов HTTP API по контракту из @tz/shared:
 *
 *   const data = await api(endpoints.bootstrap);
 *   await api(endpoints.driverDepart, { params: { id }, token });
 *   await api(endpoints.slots, { query: { date, materialId }, token });
 *
 * Обязательность params/query/body выводится из эндпоинта (параметры пути — из ':id' в пути).
 * В компонентах используйте useApi() из '@/lib/auth' — он сам подставляет токен своей зоны.
 * Ошибки — всегда ApiError с кодом из ERROR_CODES либо 'network' | 'timeout' | 'aborted'.
 */
import { ApiErrorBody, buildPath, ERROR_CODES, type Endpoint, type ErrorCode, type ResOf } from '@tz/shared';
import type { z } from 'zod';
import { liveActions } from './store';

// ───────────────────────── Ошибки ─────────────────────────

export type ApiErrorCode = ErrorCode | 'network' | 'timeout' | 'aborted';

export class ApiError extends Error {
  override readonly name = 'ApiError';
  readonly code: ApiErrorCode;
  /** HTTP-статус; 0 — ответа не было (сеть, таймаут, отмена). */
  readonly status: number;
  readonly details: unknown;

  constructor(code: ApiErrorCode, status: number, message: string, details?: unknown) {
    super(message);
    this.code = code;
    this.status = status;
    this.details = details;
  }

  /** 4xx: повторять запрос бессмысленно — ошибка в данных или правах. */
  get isClientError(): boolean {
    return this.status >= 400 && this.status < 500;
  }
}

export function isApiError(error: unknown): error is ApiError {
  return error instanceof ApiError;
}

const STATUS_CODES: Readonly<Record<number, ErrorCode>> = {
  400: 'validation',
  401: 'unauthorized',
  403: 'forbidden',
  404: 'not_found',
  409: 'conflict',
  422: 'validation',
  429: 'rate_limited',
};

function isErrorCode(value: string): value is ErrorCode {
  return (ERROR_CODES as readonly string[]).includes(value);
}

function errorFromResponse(status: number, payload: unknown): ApiError {
  const parsed = ApiErrorBody.safeParse(payload);
  if (parsed.success) {
    const { code, message, details } = parsed.data.error;
    return new ApiError(isErrorCode(code) ? code : 'internal', status, message, details);
  }
  return new ApiError(STATUS_CODES[status] ?? 'internal', status, `HTTP ${status}`);
}

// ───────────────────────── Типы вызова ─────────────────────────

/** Имена параметров пути: '/api/visits/:id/move' → 'id'. */
type PathParamNames<P extends string> = P extends `${string}:${infer Name}/${infer Rest}`
  ? Name | PathParamNames<`/${Rest}`>
  : P extends `${string}:${infer Name}`
    ? Name
    : never;

type ParamsOption<E extends Endpoint> = [PathParamNames<E['path']>] extends [never]
  ? { params?: undefined }
  : { params: Readonly<Record<PathParamNames<E['path']>, string>> };

/** Поле обязательно, если в схеме есть обязательные ключи; иначе — необязательно. */
type SchemaOption<E extends Endpoint, K extends 'body' | 'query'> = E extends Record<K, z.ZodType>
  ? {} extends z.input<E[K]>
    ? { [P in K]?: z.input<E[K]> }
    : { [P in K]: z.input<E[K]> }
  : { [P in K]?: undefined };

/** Что передаётся эндпоинту: параметры пути, строка запроса, тело. */
export type CallOptions<E extends Endpoint> = ParamsOption<E> & SchemaOption<E, 'body'> & SchemaOption<E, 'query'>;

export interface ResponseMeta {
  status: number;
  /** Ответ взят из офлайн-кеша сервис-воркера; время получения с сервера (реальное), иначе null. */
  cachedAt: number | null;
}

export interface RequestControl {
  signal?: AbortSignal;
  /** По умолчанию 15 с: дольше водитель на трассе ждать не станет. */
  timeoutMs?: number;
  token?: string | null;
  onMeta?: (meta: ResponseMeta) => void;
}

export type ApiOptions<E extends Endpoint> = CallOptions<E> & RequestControl;

type RequiredKeys<T> = { [K in keyof T]-?: {} extends Pick<T, K> ? never : K }[keyof T];

/** Второй аргумент можно опустить, если у эндпоинта нет обязательных параметров. */
export type ApiArgs<E extends Endpoint> = [RequiredKeys<CallOptions<E>>] extends [never]
  ? [options?: ApiOptions<E>]
  : [options: ApiOptions<E>];

export type ApiCaller = <E extends Endpoint>(endpoint: E, ...args: ApiArgs<E>) => Promise<ResOf<E>>;

/** Нетипизированная форма опций — только внутри модуля, после проверки типов на входе. */
interface LooseOptions extends RequestControl {
  params?: Readonly<Record<string, string>>;
  query?: object;
  body?: unknown;
}

// ───────────────────────── Реализация ─────────────────────────

const DEFAULT_TIMEOUT_MS = 15_000;
const CACHED_AT_HEADER = 'X-TZ-Cached-At';

/** Строка запроса: пустые значения пропускаются, массивы — повтором ключа. */
export function serializeQuery(query: object | undefined): string {
  if (!query) return '';
  const search = new URLSearchParams();
  const append = (key: string, value: unknown) => {
    if (typeof value === 'string' && value !== '') search.append(key, value);
    else if (typeof value === 'number' && Number.isFinite(value)) search.append(key, String(value));
    else if (typeof value === 'boolean') search.append(key, value ? 'true' : 'false');
  };
  for (const [key, value] of Object.entries(query)) {
    if (Array.isArray(value)) value.forEach((item) => append(key, item));
    else append(key, value);
  }
  const serialized = search.toString();
  return serialized ? `?${serialized}` : '';
}

interface LinkedSignal {
  signal: AbortSignal;
  timedOut(): boolean;
  dispose(): void;
}

/** Один сигнал на «отмену вызывающим» и «таймаут» (AbortSignal.any есть не во всех браузерах водителей). */
function linkSignal(external: AbortSignal | undefined, timeoutMs: number): LinkedSignal {
  const controller = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);
  const forwardAbort = () => controller.abort();
  if (external?.aborted) controller.abort();
  else external?.addEventListener('abort', forwardAbort, { once: true });
  return {
    signal: controller.signal,
    timedOut: () => timedOut,
    dispose() {
      clearTimeout(timer);
      external?.removeEventListener('abort', forwardAbort);
    },
  };
}

async function readPayload(response: Response): Promise<unknown> {
  const text = await response.text();
  if (!text) return undefined;
  try {
    return JSON.parse(text) as unknown;
  } catch {
    if (!response.ok) return undefined;
    throw new ApiError('internal', response.status, 'Сервер вернул не JSON');
  }
}

function parseCachedAt(response: Response): number | null {
  const raw = response.headers.get(CACHED_AT_HEADER);
  const value = raw === null ? Number.NaN : Number(raw);
  return Number.isFinite(value) ? value : null;
}

function warnContractMismatch(endpoint: Endpoint, payload: unknown): void {
  const result = endpoint.res.safeParse(payload);
  if (!result.success) {
    console.warn(`[api] ответ ${endpoint.method} ${endpoint.path} не совпадает с контрактом`, result.error.issues);
  }
}

async function request(endpoint: Endpoint, options: LooseOptions = {}): Promise<unknown> {
  const url = buildPath(endpoint.path, options.params) + serializeQuery(options.query);
  const headers: Record<string, string> = { Accept: 'application/json' };
  if (options.token) headers.Authorization = `Bearer ${options.token}`;
  let body: string | undefined;
  if (endpoint.method !== 'GET' && endpoint.body) {
    headers['Content-Type'] = 'application/json';
    body = JSON.stringify(options.body ?? {});
  }

  const linked = linkSignal(options.signal, options.timeoutMs ?? DEFAULT_TIMEOUT_MS);
  let response: Response;
  let payload: unknown;
  try {
    response = await fetch(url, { method: endpoint.method, headers, body, signal: linked.signal, credentials: 'same-origin' });
    payload = await readPayload(response);
  } catch (error) {
    if (isApiError(error)) throw error;
    if (linked.timedOut()) throw new ApiError('timeout', 0, `Таймаут ${endpoint.method} ${endpoint.path}`);
    if (options.signal?.aborted) throw new ApiError('aborted', 0, 'Запрос отменён');
    throw new ApiError('network', 0, error instanceof Error ? error.message : 'Network error');
  } finally {
    linked.dispose();
  }

  const cachedAt = parseCachedAt(response);
  if (cachedAt === null) liveActions.noteFresh();
  else liveActions.noteCached(cachedAt);
  options.onMeta?.({ status: response.status, cachedAt });

  if (!response.ok) throw errorFromResponse(response.status, payload);
  // В разработке сверяем ответ с контрактом и предупреждаем; в продакшене не падаем из-за мелочей.
  if (import.meta.env.DEV) warnContractMismatch(endpoint, payload);
  return payload;
}

/**
 * Вызов эндпоинта. Тип ответа — z.infer схемы `res` эндпоинта.
 * Приведение типов ниже — единственное место, где обобщённая сигнатура связывается с реализацией:
 * TypeScript не умеет сузить условные типы CallOptions внутри обобщённой функции.
 */
export const api = ((endpoint: Endpoint, options?: LooseOptions) => request(endpoint, options)) as ApiCaller;

export interface ApiClientConfig {
  getToken: () => string | null;
  /** Сервер отверг токен (истёк, сброс демо) — зона авторизации сотрёт его и попросит войти заново. */
  onUnauthorized?: (token: string) => void;
}

/** Клиент с токеном конкретной зоны авторизации (водитель, диспетчер, КПП…). */
export function createApiClient(config: ApiClientConfig): ApiCaller {
  const call = async (endpoint: Endpoint, options?: LooseOptions) => {
    const token = config.getToken();
    try {
      return await request(endpoint, { ...options, token });
    } catch (error) {
      if (token && isApiError(error) && error.code === 'unauthorized') config.onUnauthorized?.(token);
      throw error;
    }
  };
  return call as ApiCaller;
}
