/**
 * Облачный SMS-провайдер по HTTP (Mobizon, SMSC.kz и подобные) через шаблон URL.
 *
 * Пример для Mobizon:
 *   https://api.mobizon.kz/service/message/sendsmsmessage?output=json&api=v1&apiKey={apiKey}&recipient={phone}&text={text}&from={sender}
 * Подстановки (значения URL-кодируются): {phone} — цифры без «+» (77011234567),
 * {phoneE164} — с «+», {text}, {apiKey}, {sender}. Запрос — POST без тела.
 *
 * Разбор ответа (допущения, проверенные на документации Mobizon и SMSC):
 *  - HTTP 5xx/429 и сетевые ошибки — временные, повторяем с паузой;
 *  - прочие не-2xx — постоянная ошибка (ключ, баланс, номер);
 *  - JSON с числовым `code` ≠ 0 (Mobizon) или с полем `error`/`error_code` (SMSC) — постоянная ошибка;
 *  - id сообщения ищем в data.messageId, data.id, messageId, id, message_id;
 *  - 2xx без JSON (простые шлюзы отвечают «OK») — успех без id.
 * Повтор после тайм-аута может изредка продублировать SMS — это лучше, чем водитель,
 * не получивший вызов на КПП.
 */
import { AdapterError, describeError } from '../errors';
import type { AdapterLogger, SmsChannel, SmsGateway, SmsMessage, SmsSendResult } from '../types';
import { backoffDelayMs, sleep, type BackoffOptions } from '../util/backoff';
import { isRecord, parseJsonSafely, readBodyText, type FetchFn } from '../util/http';
import { countSmsSegments } from './sms-text';

const ADAPTER = 'sms:http';
const REQUIRED_PLACEHOLDERS = ['{phone}', '{text}'] as const;

export interface HttpSmsOptions {
  urlTemplate: string;
  apiKey: string;
  sender: string;
  log: AdapterLogger;
  fetchFn?: FetchFn;
  timeoutMs?: number;
  /** Всего попыток, включая первую. */
  attempts?: number;
  backoff?: BackoffOptions;
  /** Пауза между попытками; подменяется в тестах. */
  sleepFn?: (ms: number) => Promise<void>;
}

type ProviderOutcome =
  | { ok: true; providerId: string | null }
  | { ok: false; retryable: boolean; message: string };

const DEFAULT_RETRY_BACKOFF: BackoffOptions = { initialMs: 1_000, maxMs: 8_000, factor: 2, jitter: 0 };

export class HttpSmsGateway implements SmsGateway {
  readonly kind = 'http';
  private readonly fetchFn: FetchFn;
  private readonly timeoutMs: number;
  private readonly attempts: number;
  private readonly backoff: BackoffOptions;
  private readonly sleepFn: (ms: number) => Promise<void>;

  constructor(private readonly options: HttpSmsOptions) {
    const missing = REQUIRED_PLACEHOLDERS.filter((p) => !options.urlTemplate.includes(p));
    if (missing.length > 0) {
      throw new AdapterError(ADAPTER, `SMS_HTTP_URL must contain ${missing.join(' and ')}`, false);
    }
    this.fetchFn = options.fetchFn ?? fetch;
    this.timeoutMs = options.timeoutMs ?? 10_000;
    this.attempts = Math.max(1, options.attempts ?? 3);
    this.backoff = options.backoff ?? DEFAULT_RETRY_BACKOFF;
    this.sleepFn = options.sleepFn ?? sleep;
  }

  channel(): SmsChannel {
    return 'provider';
  }

  async send(message: SmsMessage): Promise<SmsSendResult> {
    const url = this.buildUrl(message);
    let lastError: AdapterError | null = null;
    for (let attempt = 0; attempt < this.attempts; attempt++) {
      if (attempt > 0) await this.sleepFn(backoffDelayMs(attempt - 1, this.backoff, Math.random));
      const outcome = await this.attempt(url);
      if (outcome.ok) {
        return { channel: 'provider', providerId: outcome.providerId, parts: countSmsSegments(message.text).parts };
      }
      lastError = new AdapterError(ADAPTER, outcome.message, outcome.retryable, { details: { attempt: attempt + 1 } });
      if (!outcome.retryable) break;
      this.options.log.warn({ attempt: attempt + 1, reason: outcome.message }, 'SMS provider request failed, retrying');
    }
    throw lastError ?? new AdapterError(ADAPTER, 'SMS was not sent', true);
  }

  stop(): void {
    // HTTP-шлюз не держит соединений между отправками.
  }

  private buildUrl(message: SmsMessage): string {
    const values: Record<string, string> = {
      '{phone}': message.phone.replace(/\D/g, ''),
      '{phoneE164}': message.phone,
      '{text}': message.text,
      '{apiKey}': this.options.apiKey,
      '{sender}': this.options.sender,
    };
    let url = this.options.urlTemplate;
    for (const [placeholder, value] of Object.entries(values)) {
      url = url.replaceAll(placeholder, encodeURIComponent(value));
    }
    return url;
  }

  private async attempt(url: string): Promise<ProviderOutcome> {
    let response: Response;
    try {
      response = await this.fetchFn(url, { method: 'POST', signal: AbortSignal.timeout(this.timeoutMs) });
    } catch (err) {
      return { ok: false, retryable: true, message: `SMS provider unreachable: ${describeError(err)}` };
    }
    return interpretProviderResponse(response.status, await readBodyText(response));
  }
}

/** Чистая функция разбора ответа провайдера — проверяется тестами без сети. */
export function interpretProviderResponse(status: number, body: string): ProviderOutcome {
  if (status === 429 || status >= 500) return { ok: false, retryable: true, message: `SMS provider HTTP ${status}` };
  if (status < 200 || status >= 300) {
    return { ok: false, retryable: false, message: `SMS provider rejected request: HTTP ${status} ${body.slice(0, 200)}` };
  }
  const json = parseJsonSafely(body);
  if (!isRecord(json)) return { ok: true, providerId: null };
  if (typeof json.code === 'number' && json.code !== 0) {
    return { ok: false, retryable: false, message: `SMS provider error code ${json.code}: ${String(json.message ?? '')}` };
  }
  if (json.error !== undefined || json.error_code !== undefined) {
    return { ok: false, retryable: false, message: `SMS provider error: ${String(json.error ?? json.error_code)}` };
  }
  return { ok: true, providerId: extractProviderId(json) };
}

function extractProviderId(json: Record<string, unknown>): string | null {
  const data = isRecord(json.data) ? json.data : {};
  const candidates = [data.messageId, data.id, json.messageId, json.id, json.message_id];
  const found = candidates.find((v) => typeof v === 'string' || typeof v === 'number');
  return found === undefined ? null : String(found);
}
