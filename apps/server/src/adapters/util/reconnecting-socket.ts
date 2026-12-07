/**
 * TCP-соединение с устройством, которое само переподключается с экспоненциальной паузой.
 * Общая основа для Modbus TCP (весовые терминалы, реле) и AT-команд модема через
 * TCP-мост последовательного порта (ser2net, Moxa NPort и т. п.).
 *
 * Пауза растёт после каждой неудачной попытки и сбрасывается после успешного подключения.
 */
import { createConnection, type Socket } from 'node:net';
import { AdapterError, describeError } from '../errors';
import type { AdapterLogger, Unsubscribe } from '../types';
import { backoffDelayMs, DEFAULT_BACKOFF, type BackoffOptions } from './backoff';
import { Emitter } from './emitter';
import type { Rng } from './random';

export interface TcpEndpoint {
  host: string;
  port: number;
}

export interface ReconnectingSocketOptions {
  endpoint: TcpEndpoint;
  /** Имя адаптера для логов и ошибок: 'modbus', 'gsm'. */
  adapter: string;
  log: AdapterLogger;
  connectTimeoutMs?: number;
  backoff?: Partial<BackoffOptions>;
  rng?: Rng;
}

export class ReconnectingSocket {
  private socket: Socket | null = null;
  private connected = false;
  private running = false;
  private failedAttempts = 0;
  private retryTimer: NodeJS.Timeout | null = null;
  private readonly data: Emitter<Buffer>;
  private readonly status: Emitter<boolean>;
  private readonly backoff: BackoffOptions;
  private readonly connectTimeoutMs: number;
  private readonly rng: Rng;
  readonly label: string;

  constructor(private readonly options: ReconnectingSocketOptions) {
    this.label = `${options.endpoint.host}:${options.endpoint.port}`;
    this.backoff = { ...DEFAULT_BACKOFF, ...options.backoff };
    this.connectTimeoutMs = options.connectTimeoutMs ?? 3_000;
    this.rng = options.rng ?? Math.random;
    this.data = new Emitter(options.log, `${options.adapter}.data`);
    this.status = new Emitter(options.log, `${options.adapter}.status`);
  }

  start(): void {
    if (this.running) return;
    this.running = true;
    this.connect();
  }

  /** Остановить и не переподключаться. Статус «отключено» сообщается синхронно. */
  stop(): void {
    this.running = false;
    if (this.retryTimer) clearTimeout(this.retryTimer);
    this.retryTimer = null;
    const socket = this.socket;
    if (!socket) return;
    this.socket = null;
    socket.destroy();
    if (this.connected) {
      this.connected = false;
      this.status.emit(false);
    }
  }

  isConnected(): boolean {
    return this.connected;
  }

  onData(listener: (chunk: Buffer) => void): Unsubscribe {
    return this.data.on(listener);
  }

  /** true — соединение установлено, false — потеряно. */
  onStatus(listener: (connected: boolean) => void): Unsubscribe {
    return this.status.on(listener);
  }

  write(payload: Buffer | string): void {
    if (!this.socket || !this.connected) {
      throw new AdapterError(this.options.adapter, `Not connected to ${this.label}`, true);
    }
    this.socket.write(payload);
  }

  /** Разорвать текущее соединение (протокол рассинхронизировался) — дальше штатное переподключение. */
  dropConnection(reason: string): void {
    if (!this.socket) return;
    this.options.log.warn({ adapter: this.options.adapter, endpoint: this.label, reason }, 'dropping device connection');
    this.socket.destroy();
  }

  /** Дождаться соединения не дольше timeoutMs. */
  waitForConnection(timeoutMs: number): Promise<void> {
    if (this.connected) return Promise.resolve();
    if (!this.running) {
      return Promise.reject(new AdapterError(this.options.adapter, `Connection to ${this.label} is stopped`, false));
    }
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        unsubscribe();
        reject(new AdapterError(this.options.adapter, `No connection to ${this.label} within ${timeoutMs} ms`, true));
      }, timeoutMs);
      const unsubscribe = this.status.on((connected) => {
        if (!connected) return;
        clearTimeout(timer);
        unsubscribe();
        resolve();
      });
    });
  }

  private connect(): void {
    const { host, port } = this.options.endpoint;
    const socket = createConnection({ host, port });
    this.socket = socket;
    let lastError: unknown = null;

    const connectTimer = setTimeout(() => {
      socket.destroy(new Error(`connect timeout after ${this.connectTimeoutMs} ms`));
    }, this.connectTimeoutMs);

    socket.once('connect', () => {
      clearTimeout(connectTimer);
      socket.setNoDelay(true);
      socket.setKeepAlive(true, 10_000);
      this.connected = true;
      this.failedAttempts = 0;
      this.options.log.info({ adapter: this.options.adapter, endpoint: this.label }, 'device connected');
      this.status.emit(true);
    });
    socket.on('data', (chunk: Buffer) => this.data.emit(chunk));
    // 'error' всегда сопровождается 'close' — там и решаем, что делать дальше.
    socket.on('error', (err) => {
      lastError = err;
    });
    socket.once('close', () => {
      clearTimeout(connectTimer);
      if (this.socket !== socket) return;
      this.socket = null;
      const wasConnected = this.connected;
      this.connected = false;
      if (wasConnected) {
        this.options.log.warn(
          { adapter: this.options.adapter, endpoint: this.label, reason: lastError ? describeError(lastError) : 'closed' },
          'device disconnected',
        );
        this.status.emit(false);
      }
      if (this.running) this.scheduleReconnect(lastError);
    });
  }

  private scheduleReconnect(lastError: unknown): void {
    const delayMs = backoffDelayMs(this.failedAttempts, this.backoff, this.rng);
    this.failedAttempts++;
    if (lastError !== null) {
      this.options.log.warn(
        {
          adapter: this.options.adapter,
          endpoint: this.label,
          attempt: this.failedAttempts,
          retryInMs: delayMs,
          reason: describeError(lastError),
        },
        'device connection failed',
      );
    }
    this.retryTimer = setTimeout(() => {
      this.retryTimer = null;
      if (this.running) this.connect();
    }, delayMs);
  }
}
