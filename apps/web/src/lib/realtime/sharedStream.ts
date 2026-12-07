/**
 * Один поток событий SSE на все вкладки и iframe сайта.
 *
 * Почему: сервер говорит по HTTP/1.1, браузер держит не больше шести соединений на сервер
 * (на все вкладки и iframe вместе), а поток SSE занимает соединение навсегда. Демо-раскладка —
 * /split с двумя iframe плюс пять вкладок — открывала 7–8 потоков, и любой запрос API
 * в любой вкладке вставал в очередь до таймаута.
 *
 * Как: участники с одним ключом (streamKey.ts) выбирают ведущего (election.ts). Ведущий держит
 * EventStream со своим токеном и пересылает события и состояние связи остальным по BroadcastChannel.
 * Итого не больше двух соединений: поток персонала и поток водителя. Ведущий закрыл вкладку,
 * вышел или его токен отвергнут (зона авторизации стирает токен → участник останавливается) —
 * лидерство переходит к следующему, и тот открывает поток со своим токеном.
 * После любого перерыва связи участники перезапрашивают данные: события за перерыв потеряны.
 */
import { SERVER_EVENT_TYPES, type ServerEvent } from '@tz/shared';
import { z } from 'zod';
import { EventStream, type EventStreamOptions } from '../sse';
import { CONNECTION_STATUSES, type ConnectionStatus } from '../store';
import { browserChannel, type ChannelPort, type OpenChannel } from './channel';
import {
  HeartbeatElection,
  LockElection,
  type ElectionHandlers,
  type LeaderElection,
  type LockRequester,
} from './election';

/** Версия протокола в именах каналов и замков: вкладки разных версий приложения не смешиваются. */
const PROTOCOL = 'tz.sse.v1';
const WATCHDOG_PERIOD_MS = 1_000;
/**
 * Ведущий «на связи», но не пересылает ничего дольше этого (часы приходят раз в секунду) —
 * значит, его вкладка зависла или её заморозил браузер. Больше 12 с его собственного сторожа тишины.
 */
const LEADER_SILENCE_MS = 15_000;
/** Разброс порога, чтобы последователи не забирали поток все разом. */
const LEADER_SILENCE_JITTER_MS = 3_000;

export interface StreamHandle {
  start(): void;
  stop(): void;
  wake(): void;
}

export type StreamFactory = (options: EventStreamOptions) => StreamHandle;

export interface SharingEnv {
  openChannel: OpenChannel;
  createElection(name: string, handlers: ElectionHandlers): LeaderElection;
  /** Подписка на «пробуждение»: вкладка снова видна или вернулась сеть. */
  onWake(listener: () => void): () => void;
}

export interface SharedStreamEnv {
  createStream: StreamFactory;
  /** null — BroadcastChannel недоступен: каждая вкладка держит свой поток, как раньше. */
  sharing: SharingEnv | null;
  random?: () => number;
}

export interface SharedStreamOptions {
  /** Участники с одинаковым ключом делят поток (streamKeyFor). */
  key: string;
  /** Токен, с которым этот участник откроет поток, если станет ведущим. */
  token: string;
  onEvent(event: ServerEvent): void;
  onStatus(status: ConnectionStatus): void;
  /** Связь восстановлена после перерыва: события за перерыв потеряны — перезапросить данные. */
  onResync(): void;
  /** Поток этого участника не открылся: возможно, токен отвергнут — пусть зона авторизации проверит его. */
  onOpenFailed(): void;
}

export type ParticipantRole = 'idle' | 'solo' | 'follower' | 'leader';

// ───────────────────────── Сообщения канала ─────────────────────────

const SERVER_EVENT_TYPE_SET: ReadonlySet<string> = new Set(SERVER_EVENT_TYPES);

/** Событие уже разобрано ведущим (в разработке — сверено со схемой контракта); здесь — только форма. */
const ForwardedEvent = z.custom<ServerEvent>(
  (value) =>
    typeof value === 'object' &&
    value !== null &&
    'type' in value &&
    'data' in value &&
    typeof value.type === 'string' &&
    SERVER_EVENT_TYPE_SET.has(value.type),
);
const Status = z.enum(CONNECTION_STATUSES);

const StreamMessage = z.discriminatedUnion('kind', [
  // Ведущий → все: событие сервера и смена состояния связи.
  z.object({ kind: z.literal('event'), event: ForwardedEvent }),
  z.object({ kind: z.literal('status'), status: Status }),
  // Новый участник → ведущему: «какое сейчас состояние?»; ответ — только ему.
  z.object({ kind: z.literal('hello'), from: z.string() }),
  z.object({ kind: z.literal('welcome'), to: z.string(), status: Status }),
  // Последователь → ведущему: вкладка снова видна или вернулась сеть — переподключись, не дожидаясь паузы.
  z.object({ kind: z.literal('wake') }),
]);
type StreamMessage = z.infer<typeof StreamMessage>;

function randomId(random: () => number): string {
  return `${Date.now().toString(36)}-${random().toString(36).slice(2, 10)}`;
}

// ───────────────────────── Участник ─────────────────────────

export class SharedEventStream {
  private role: ParticipantRole = 'idle';
  private readonly id: string;
  private readonly silenceLimitMs: number;
  private status: ConnectionStatus = 'idle';
  private wasOnline = false;
  private lastLeaderSignalAt = 0;
  private channel: ChannelPort | null = null;
  private election: LeaderElection | null = null;
  private stream: StreamHandle | null = null;
  private watchdog: ReturnType<typeof setInterval> | null = null;
  private unsubscribeWake: (() => void) | null = null;

  constructor(
    private readonly options: SharedStreamOptions,
    private readonly env: SharedStreamEnv,
  ) {
    const random = env.random ?? Math.random;
    this.id = randomId(random);
    this.silenceLimitMs = LEADER_SILENCE_MS + random() * LEADER_SILENCE_JITTER_MS;
  }

  get currentRole(): ParticipantRole {
    return this.role;
  }

  start(): void {
    if (this.role !== 'idle') return;
    const sharing = this.env.sharing;
    if (!sharing) {
      this.role = 'solo';
      this.openStream();
      return;
    }
    this.role = 'follower';
    this.setStatus('connecting');
    this.lastLeaderSignalAt = Date.now();
    this.channel = sharing.openChannel(`${PROTOCOL}.${this.options.key}`, (raw) => this.handleMessage(raw));
    this.post({ kind: 'hello', from: this.id });
    this.watchdog = setInterval(this.checkLeader, WATCHDOG_PERIOD_MS);
    this.unsubscribeWake = sharing.onWake(this.handleWake);
    this.election = sharing.createElection(`${PROTOCOL}.${this.options.key}.leader`, {
      onElected: this.handleElected,
      onDeposed: this.handleDeposed,
    });
    this.election.start();
  }

  stop(): void {
    if (this.role === 'idle') return;
    this.role = 'idle';
    // Сначала закрыть свой поток, потом отдать лидерство: иначе на миг откроются два соединения.
    this.closeStream();
    this.election?.stop();
    this.election = null;
    if (this.watchdog !== null) clearInterval(this.watchdog);
    this.watchdog = null;
    this.unsubscribeWake?.();
    this.unsubscribeWake = null;
    this.channel?.close();
    this.channel = null;
    this.setStatus('idle');
    this.wasOnline = false;
  }

  // ── Ведущий ──

  private readonly handleElected = (): void => {
    if (this.role !== 'follower') return;
    this.role = 'leader';
    this.openStream();
  };

  private readonly handleDeposed = (): void => {
    if (this.role !== 'leader') return;
    this.role = 'follower';
    this.closeStream();
    this.lastLeaderSignalAt = Date.now();
    this.post({ kind: 'hello', from: this.id });
  };

  private openStream(): void {
    const stream = this.env.createStream({
      token: this.options.token,
      onEvent: (event) => {
        if (this.stream !== stream) return;
        this.post({ kind: 'event', event });
        this.options.onEvent(event);
      },
      onStatus: (status) => {
        // 'idle' приходит, когда поток закрыли мы сами; своё состояние участник ведёт сам.
        if (this.stream !== stream || status === 'idle') return;
        this.post({ kind: 'status', status });
        this.setStatus(status);
      },
      onOpenFailed: () => {
        if (this.stream === stream) this.options.onOpenFailed();
      },
    });
    this.stream = stream;
    stream.start();
  }

  private closeStream(): void {
    const stream = this.stream;
    this.stream = null;
    stream?.stop();
  }

  // ── Последователь ──

  private handleMessage(raw: unknown): void {
    const parsed = StreamMessage.safeParse(raw);
    if (!parsed.success) return;
    const message = parsed.data;
    if (this.role === 'leader') {
      if (message.kind === 'hello') this.post({ kind: 'welcome', to: message.from, status: this.status });
      else if (message.kind === 'wake') this.stream?.wake();
      return;
    }
    if (this.role !== 'follower') return;
    switch (message.kind) {
      case 'event':
        this.lastLeaderSignalAt = Date.now();
        this.options.onEvent(message.event);
        return;
      case 'status':
        this.followStatus(message.status);
        return;
      case 'welcome':
        if (message.to === this.id) this.followStatus(message.status);
        return;
      case 'hello':
      case 'wake':
        return; // адресованы ведущему
    }
  }

  private followStatus(status: ConnectionStatus): void {
    this.lastLeaderSignalAt = Date.now();
    if (status !== 'idle') this.setStatus(status);
  }

  /**
   * Ведущий молчит, хотя должен пересылать часы каждую секунду. Пока он переподключается
   * ('reconnecting'), тишина законна — тогда не трогаем.
   */
  private readonly checkLeader = (): void => {
    if (this.role !== 'follower' || this.status === 'reconnecting') return;
    if (Date.now() - this.lastLeaderSignalAt < this.silenceLimitMs) return;
    this.lastLeaderSignalAt = Date.now();
    console.warn('[realtime] ведущая вкладка не пересылает события — открываем поток здесь');
    this.election?.takeOver();
  };

  private readonly handleWake = (): void => {
    if (this.role === 'follower') this.post({ kind: 'wake' });
  };

  // ── Общее ──

  private setStatus(status: ConnectionStatus): void {
    if (status === this.status) return;
    const resumed = status === 'online' && this.wasOnline;
    if (status === 'online') this.wasOnline = true;
    this.status = status;
    this.options.onStatus(status);
    if (resumed) this.options.onResync();
  }

  private post(message: StreamMessage): void {
    this.channel?.post(message);
  }
}

// ───────────────────────── Браузер ─────────────────────────

function webLocks(): LockRequester | null {
  // Web Locks есть только в безопасном контексте (https, localhost); по http://IP свойства нет.
  return typeof navigator !== 'undefined' && 'locks' in navigator ? navigator.locks : null;
}

function subscribeWake(listener: () => void): () => void {
  const onVisibility = () => {
    if (document.visibilityState === 'visible') listener();
  };
  window.addEventListener('online', listener);
  document.addEventListener('visibilitychange', onVisibility);
  return () => {
    window.removeEventListener('online', listener);
    document.removeEventListener('visibilitychange', onVisibility);
  };
}

export function browserStreamEnv(): SharedStreamEnv {
  const createStream: StreamFactory = (options) => new EventStream(options);
  const openChannel = browserChannel();
  if (!openChannel) return { createStream, sharing: null };
  const locks = webLocks();
  return {
    createStream,
    sharing: {
      openChannel,
      onWake: subscribeWake,
      createElection: (name, handlers) =>
        locks
          ? new LockElection(locks, name, handlers)
          : new HeartbeatElection({ openChannel, name, handlers, id: randomId(Math.random), page: window }),
    },
  };
}
