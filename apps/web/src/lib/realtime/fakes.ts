/**
 * Подделки браузера для тестов общего потока: BroadcastChannel, Web Locks и EventStream.
 * Ведут себя как браузер в главном: сообщения и выдача замка асинхронны (через таймер,
 * поэтому управляются vi.useFakeTimers), себе сообщение не приходит, «падение» вкладки
 * закрывает её каналы и отпускает её замки без участия кода вкладки. В приложении не используются.
 */
import type { ServerEvent } from '@tz/shared';
import type { EventStreamOptions } from '../sse';
import type { ConnectionStatus } from '../store';
import type { OpenChannel } from './channel';
import type { LockRequester } from './election';
import type { StreamHandle } from './sharedStream';

// ───────────────────────── BroadcastChannel ─────────────────────────

interface FakePort {
  tabId: string;
  name: string;
  onMessage: (message: unknown) => void;
  closed: boolean;
}

export class FakeBroadcastHub {
  private readonly ports = new Set<FakePort>();
  /** Одна очередь на всех: сообщения одного отправителя приходят в порядке отправки, как в браузере. */
  private readonly inbox: { port: FakePort; message: unknown }[] = [];
  private flushScheduled = false;

  /** Фабрика каналов одной вкладки. */
  forTab(tabId: string): OpenChannel {
    return (name, onMessage) => {
      const port: FakePort = { tabId, name, onMessage, closed: false };
      this.ports.add(port);
      return {
        post: (message) => this.deliver(port, message),
        close: () => this.closePort(port),
      };
    };
  }

  /** Вкладка упала: её каналы молча закрываются. */
  kill(tabId: string): void {
    for (const port of this.ports) if (port.tabId === tabId) this.closePort(port);
  }

  private deliver(from: FakePort, message: unknown): void {
    if (from.closed) return;
    // structuredClone — как настоящий канал: несериализуемое сообщение упадёт и в тесте.
    const copy = structuredClone(message);
    for (const port of this.ports) {
      if (port !== from && port.name === from.name) this.inbox.push({ port, message: copy });
    }
    if (this.flushScheduled) return;
    this.flushScheduled = true;
    setTimeout(() => this.flush(), 0);
  }

  private flush(): void {
    this.flushScheduled = false;
    // Ответы, отправленные из обработчиков, встают в очередь и уйдут следующей пачкой.
    for (const { port, message } of this.inbox.splice(0)) {
      if (!port.closed) port.onMessage(structuredClone(message));
    }
  }

  private closePort(port: FakePort): void {
    port.closed = true;
    this.ports.delete(port);
  }
}

// ───────────────────────── Web Locks ─────────────────────────

interface LockRequest {
  tabId: string;
  name: string;
  callback: () => Promise<void> | undefined;
  resolve: (value: unknown) => void;
  reject: (error: unknown) => void;
}

function abortError(message: string): DOMException {
  return new DOMException(message, 'AbortError');
}

/** Исключающие замки с очередью, отменой по signal и перехватом (steal), как в navigator.locks. */
export class FakeLockRegistry {
  private readonly held = new Map<string, LockRequest>();
  private readonly queues = new Map<string, LockRequest[]>();

  forTab(tabId: string): LockRequester {
    return { request: (name, options, callback) => this.request(tabId, name, options, callback) };
  }

  holderOf(name: string): string | null {
    return this.held.get(name)?.tabId ?? null;
  }

  /** Вкладка упала: браузер отпускает её замки и убирает её запросы из очередей. */
  kill(tabId: string): void {
    for (const [name, queue] of this.queues) {
      this.queues.set(
        name,
        queue.filter((request) => request.tabId !== tabId),
      );
    }
    for (const [name, request] of this.held) {
      if (request.tabId !== tabId) continue;
      this.held.delete(name);
      this.process(name);
    }
  }

  private request(
    tabId: string,
    name: string,
    options: LockOptions,
    callback: () => Promise<void> | undefined,
  ): Promise<unknown> {
    return new Promise((resolve, reject) => {
      const request: LockRequest = { tabId, name, callback, resolve, reject };
      if (options.steal) {
        const current = this.held.get(name);
        this.held.delete(name);
        current?.reject(abortError('Lock stolen'));
        this.grant(request);
        return;
      }
      const { signal } = options;
      if (signal?.aborted) {
        reject(abortError('Request aborted'));
        return;
      }
      signal?.addEventListener(
        'abort',
        () => {
          const queue = this.queue(name);
          const index = queue.indexOf(request);
          if (index < 0) return; // уже выдан — отмена на выданный замок не действует
          queue.splice(index, 1);
          reject(abortError('Request aborted'));
        },
        { once: true },
      );
      this.queue(name).push(request);
      this.process(name);
    });
  }

  private queue(name: string): LockRequest[] {
    let queue = this.queues.get(name);
    if (!queue) {
      queue = [];
      this.queues.set(name, queue);
    }
    return queue;
  }

  private process(name: string): void {
    if (this.held.has(name)) return;
    const next = this.queue(name).shift();
    if (next) this.grant(next);
  }

  private grant(request: LockRequest): void {
    this.held.set(request.name, request);
    setTimeout(() => {
      if (this.held.get(request.name) !== request) return; // украли или вкладка упала до вызова
      Promise.resolve(request.callback()).then(
        (value) => this.finish(request, () => request.resolve(value)),
        (error: unknown) => this.finish(request, () => request.reject(error)),
      );
    }, 0);
  }

  private finish(request: LockRequest, settle: () => void): void {
    if (this.held.get(request.name) !== request) return; // замок уже отобрали — промис отклонён
    this.held.delete(request.name);
    settle();
    this.process(request.name);
  }
}

// ───────────────────────── EventStream ─────────────────────────

/** Поток без сети: тест сам «открывает» его, шлёт события и роняет. */
export class FakeStream implements StreamHandle {
  open = false;
  wakes = 0;

  constructor(readonly options: EventStreamOptions) {}

  start(): void {
    this.open = true;
    this.options.onStatus('connecting');
  }

  stop(): void {
    this.open = false;
    this.options.onStatus('idle');
  }

  wake(): void {
    this.wakes += 1;
  }

  connect(): void {
    this.options.onStatus('online');
  }

  drop(status: ConnectionStatus = 'reconnecting'): void {
    this.options.onStatus(status);
  }

  failOpen(): void {
    this.options.onOpenFailed?.();
    this.options.onStatus('reconnecting');
  }

  emit(event: ServerEvent): void {
    this.options.onEvent(event);
  }
}
