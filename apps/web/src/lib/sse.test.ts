import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { EventStream } from './sse';
import type { ConnectionStatus } from './store';

/** EventSource без сети: тест сам открывает и роняет соединение. */
class FakeEventSource {
  static readonly CONNECTING = 0;
  static readonly OPEN = 1;
  static readonly CLOSED = 2;
  static instances: FakeEventSource[] = [];

  readyState = FakeEventSource.CONNECTING;
  onopen: (() => void) | null = null;
  onerror: (() => void) | null = null;

  constructor(readonly url: string) {
    FakeEventSource.instances.push(this);
  }

  addEventListener(): void {}

  close(): void {
    this.readyState = FakeEventSource.CLOSED;
  }

  accept(): void {
    this.readyState = FakeEventSource.OPEN;
    this.onopen?.();
  }

  fail(): void {
    this.readyState = FakeEventSource.CLOSED;
    this.onerror?.();
  }
}

function lastSource(): FakeEventSource {
  const source = FakeEventSource.instances.at(-1);
  if (!source) throw new Error('поток не создан');
  return source;
}

function createStream() {
  const statuses: ConnectionStatus[] = [];
  let openFailures = 0;
  const stream = new EventStream({
    token: 't',
    onEvent: () => undefined,
    onStatus: (status) => statuses.push(status),
    onOpenFailed: () => (openFailures += 1),
  });
  return { stream, statuses, openFailures: () => openFailures };
}

beforeEach(() => {
  vi.useFakeTimers();
  FakeEventSource.instances = [];
  vi.stubGlobal('EventSource', FakeEventSource);
  // Таймеры окна — те же поддельные, что и глобальные (берём их в момент вызова).
  vi.stubGlobal(
    'window',
    Object.assign(new EventTarget(), {
      setTimeout: (handler: () => void, ms: number) => setTimeout(handler, ms),
      clearTimeout: (id: ReturnType<typeof setTimeout>) => clearTimeout(id),
      setInterval: (handler: () => void, ms: number) => setInterval(handler, ms),
      clearInterval: (id: ReturnType<typeof setInterval>) => clearInterval(id),
    }),
  );
  vi.stubGlobal('document', Object.assign(new EventTarget(), { visibilityState: 'visible' }));
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('EventStream', () => {
  it('ошибка до открытия — повод проверить токен; обрыв уже открытого потока — нет', async () => {
    const { stream, statuses, openFailures } = createStream();
    stream.start();

    lastSource().fail();
    expect(openFailures()).toBe(1);
    expect(statuses.at(-1)).toBe('reconnecting');

    await vi.advanceTimersByTimeAsync(1_000);
    lastSource().accept();
    expect(statuses.at(-1)).toBe('online');
    lastSource().fail();
    expect(openFailures()).toBe(1);
    stream.stop();
  });

  it('wake переподключает сразу, если поток не открыт, и не трогает открытый', () => {
    const { stream } = createStream();
    stream.start();
    lastSource().fail(); // ждёт паузы перед повтором

    stream.wake();
    expect(FakeEventSource.instances).toHaveLength(2);

    lastSource().accept();
    stream.wake();
    expect(FakeEventSource.instances).toHaveLength(2);
    stream.stop();
  });
});
