/**
 * Поток событий сервера (SSE, GET /api/events?token=…) с переподключением.
 *
 * Почему своё переподключение, а не встроенное в EventSource: при ответе сервера не-200
 * (например, 401 после сброса демо) браузер закрывает поток навсегда, а при обрыве сети
 * переподключается без паузы. Здесь — экспоненциальная пауза с разбросом (1 с → 30 с),
 * мгновенная попытка при возврате сети или вкладки и сторож «тишины»: события `clock`
 * приходят раз в секунду, и если поток молчит 12 с — он мёртв, хотя сокет не закрыт
 * (так бывает, когда сервер упал за прокси: прокси держит соединение с браузером открытым).
 *
 * Напрямую поток создаёт только ведущая вкладка (lib/realtime/sharedStream.ts): одно соединение
 * на всех, иначе вкладки и iframe исчерпают лимит браузера в шесть соединений на сервер.
 */
import {
  AiDecisionDTO,
  AlertDTO,
  ClockDTO,
  DriverNotificationDTO,
  GateStateDTO,
  PlateReadDTO,
  ScaleStateDTO,
  SERVER_EVENT_TYPES,
  SmsDTO,
  VisitDTO,
  type ServerEvent,
  type ServerEventMap,
  type ServerEventType,
} from '@tz/shared';
import type { z } from 'zod';
import type { ConnectionStatus } from './store';

export interface EventStreamOptions {
  token: string;
  onEvent: (event: ServerEvent) => void;
  onStatus: (status: ConnectionStatus) => void;
  /**
   * Поток не открылся (ошибка до onopen). EventSource не сообщает HTTP-статус, поэтому отличить
   * отказ в токене (401) от недоступного сервера может только вызывающий — отдельным запросом.
   */
  onOpenFailed?: () => void;
  /** Сколько молчания считать обрывом. */
  silenceTimeoutMs?: number;
}

const MIN_RETRY_MS = 1_000;
const MAX_RETRY_MS = 30_000;
const DEFAULT_SILENCE_TIMEOUT_MS = 12_000;
const WATCHDOG_PERIOD_MS = 2_000;

export function eventsUrl(token: string): string {
  return `/api/events?token=${encodeURIComponent(token)}`;
}

/** Схемы для проверки событий в режиме разработки: расхождение с контрактом видно сразу. */
const DEV_EVENT_SCHEMAS: Partial<Record<ServerEventType, z.ZodType>> = {
  clock: ClockDTO,
  visit: VisitDTO,
  alert: AlertDTO,
  ai_decision: AiDecisionDTO,
  plate_read: PlateReadDTO,
  gate: GateStateDTO,
  scale: ScaleStateDTO,
  sms: SmsDTO,
  notification: DriverNotificationDTO,
};

/**
 * Связывает тип события с его данными. Приведение нужно, потому что TypeScript не умеет
 * сопоставлять обобщённый K с членом объединения ServerEvent; данные — по контракту сервера.
 */
function toServerEvent<K extends ServerEventType>(type: K, data: ServerEventMap[K]): ServerEvent {
  return { type, data } as ServerEvent;
}

function parseEventData(type: ServerEventType, raw: string): unknown {
  const data: unknown = JSON.parse(raw);
  if (import.meta.env.DEV) {
    const result = DEV_EVENT_SCHEMAS[type]?.safeParse(data);
    if (result && !result.success) console.warn(`[sse] событие «${type}» не совпадает с контрактом`, result.error.issues);
  }
  return data;
}

export class EventStream {
  private readonly options: EventStreamOptions;
  private source: EventSource | null = null;
  private attempt = 0;
  private retryTimer: number | null = null;
  private watchdogTimer: number | null = null;
  private lastMessageAt = 0;
  private stopped = true;

  constructor(options: EventStreamOptions) {
    this.options = options;
  }

  start(): void {
    if (!this.stopped) return;
    this.stopped = false;
    window.addEventListener('online', this.handleWake);
    document.addEventListener('visibilitychange', this.handleWake);
    this.watchdogTimer = window.setInterval(this.checkSilence, WATCHDOG_PERIOD_MS);
    this.open();
  }

  stop(): void {
    this.stopped = true;
    window.removeEventListener('online', this.handleWake);
    document.removeEventListener('visibilitychange', this.handleWake);
    if (this.watchdogTimer !== null) window.clearInterval(this.watchdogTimer);
    this.watchdogTimer = null;
    this.clearRetry();
    this.closeSource();
    this.options.onStatus('idle');
  }

  /** Переподключиться сразу, если поток сейчас не открыт (вернулась сеть, вкладка снова видна). */
  wake(): void {
    if (this.stopped) return;
    if (this.source?.readyState !== EventSource.OPEN) this.reconnectNow();
  }

  private open(): void {
    this.closeSource();
    this.options.onStatus(this.attempt === 0 ? 'connecting' : 'reconnecting');
    const source = new EventSource(eventsUrl(this.options.token));
    this.source = source;
    this.lastMessageAt = Date.now();
    let opened = false;

    source.onopen = () => {
      opened = true;
      this.attempt = 0;
      this.lastMessageAt = Date.now();
      this.options.onStatus('online');
    };
    source.onerror = () => {
      if (!opened) this.options.onOpenFailed?.();
      this.scheduleReconnect();
    };
    for (const type of SERVER_EVENT_TYPES) {
      source.addEventListener(type, (message: MessageEvent<string>) => this.handleMessage(type, message.data));
    }
  }

  private handleMessage<K extends ServerEventType>(type: K, raw: string): void {
    this.lastMessageAt = Date.now();
    let data: unknown;
    try {
      data = parseEventData(type, raw);
    } catch (error) {
      console.warn(`[sse] не удалось разобрать событие «${type}»`, error);
      return;
    }
    // Данные события — по контракту ServerEventMap (в разработке проверены схемой выше).
    this.options.onEvent(toServerEvent(type, data as ServerEventMap[K]));
  }

  private scheduleReconnect(): void {
    if (this.stopped || this.retryTimer !== null) return;
    this.closeSource();
    this.options.onStatus('reconnecting');
    const base = Math.min(MAX_RETRY_MS, MIN_RETRY_MS * 2 ** this.attempt);
    const delay = base / 2 + Math.random() * (base / 2);
    this.attempt += 1;
    this.retryTimer = window.setTimeout(() => {
      this.retryTimer = null;
      if (!this.stopped) this.open();
    }, delay);
  }

  private reconnectNow(): void {
    this.clearRetry();
    this.open();
  }

  private readonly handleWake = (): void => {
    if (document.visibilityState === 'hidden') return;
    this.wake();
  };

  private readonly checkSilence = (): void => {
    if (this.stopped || this.source?.readyState !== EventSource.OPEN) return;
    const silence = Date.now() - this.lastMessageAt;
    if (silence > (this.options.silenceTimeoutMs ?? DEFAULT_SILENCE_TIMEOUT_MS)) this.scheduleReconnect();
  };

  private clearRetry(): void {
    if (this.retryTimer !== null) window.clearTimeout(this.retryTimer);
    this.retryTimer = null;
  }

  private closeSource(): void {
    if (!this.source) return;
    this.source.onopen = null;
    this.source.onerror = null;
    this.source.close();
    this.source = null;
  }
}
