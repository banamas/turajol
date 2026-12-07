import type { ServerEvent } from '@tz/shared';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ConnectionStatus } from '../store';
import { HeartbeatElection, LockElection } from './election';
import { FakeBroadcastHub, FakeLockRegistry, FakeStream } from './fakes';
import { SharedEventStream, type SharedStreamEnv } from './sharedStream';

type Mode = 'locks' | 'heartbeat' | 'none';

/** Что вкладка получила от общего потока. */
interface TabLog {
  events: ServerEvent[];
  statuses: ConnectionStatus[];
  resyncs: number;
  openFailures: number;
}

interface Tab extends TabLog {
  id: string;
  token: string;
  participant: SharedEventStream;
  page: EventTarget;
  /** Вкладка снова видна или вернулась сеть. */
  wake(): void;
}

/** Разброс таймингов — всегда худший случай: проверяем границы, а не удачу. */
const worstCaseRandom = () => 0.999;

/** Несколько вкладок одного браузера: общий BroadcastChannel, общие замки, поддельные потоки. */
function createBrowser(mode: Mode) {
  const hub = new FakeBroadcastHub();
  const locks = new FakeLockRegistry();
  const streams: FakeStream[] = [];
  const tabs: Tab[] = [];

  function open(key: string): Tab {
    const id = `tab${tabs.length + 1}`;
    const page = new EventTarget();
    const wakeListeners = new Set<() => void>();
    const openChannel = hub.forTab(id);
    const env: SharedStreamEnv = {
      random: worstCaseRandom,
      createStream: (options) => {
        const stream = new FakeStream(options);
        streams.push(stream);
        return stream;
      },
      sharing:
        mode === 'none'
          ? null
          : {
              openChannel,
              onWake: (listener) => {
                wakeListeners.add(listener);
                return () => wakeListeners.delete(listener);
              },
              createElection: (name, handlers) =>
                mode === 'locks'
                  ? new LockElection(locks.forTab(id), name, handlers)
                  : new HeartbeatElection({ openChannel, name, handlers, id, page, random: worstCaseRandom }),
            },
    };
    const token = `token-${id}`;
    const log: TabLog = { events: [], statuses: [], resyncs: 0, openFailures: 0 };
    const participant = new SharedEventStream(
      {
        key,
        token,
        onEvent: (event) => log.events.push(event),
        onStatus: (status) => log.statuses.push(status),
        onResync: () => (log.resyncs += 1),
        onOpenFailed: () => (log.openFailures += 1),
      },
      env,
    );
    const wake = () => wakeListeners.forEach((listener) => listener());
    const tab: Tab = Object.assign(log, { id, token, page, participant, wake });
    tabs.push(tab);
    participant.start();
    return tab;
  }

  return {
    open,
    /** Открытые соединения SSE во всём браузере. */
    openStreams: () => streams.filter((stream) => stream.open),
    /** Сколько соединений открывалось за всё время, включая уже закрытые. */
    streamsEverOpened: () => streams.length,
    /** Вкладка упала: браузер рвёт её соединения, закрывает каналы и отпускает замки. */
    crash(tab: Tab): void {
      hub.kill(tab.id);
      locks.kill(tab.id);
      for (const stream of streams) if (stream.options.token === tab.token) stream.open = false;
      tab.participant.stop(); // глушим таймеры «мёртвой» вкладки — наружу она уже ничего не отправит
    },
  };
}

const lastStatus = (tab: Tab): ConnectionStatus | undefined => tab.statuses.at(-1);
const settle = (ms = 50) => vi.advanceTimersByTimeAsync(ms);

const stockEvent = { type: 'stock', data: { materialId: 'coal', stockT: 1200 } } satisfies ServerEvent;
const clockEvent = {
  type: 'clock',
  data: { now: 1_700_000_000_000, speed: 10, paused: false, online: true, demo: true },
} satisfies ServerEvent;

function onlyStream(browser: ReturnType<typeof createBrowser>): FakeStream {
  const streams = browser.openStreams();
  expect(streams).toHaveLength(1);
  const [stream] = streams;
  if (!stream) throw new Error('нет открытого потока');
  return stream;
}

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('общий поток событий: Web Locks', () => {
  it('демо-раскладка (7 участников персонала и 2 водителя) держит ровно два соединения', async () => {
    const browser = createBrowser('locks');
    const staff = Array.from({ length: 7 }, () => browser.open('staff'));
    const drivers = [browser.open('driver:d1'), browser.open('driver:d1')];
    await settle();

    expect(browser.openStreams()).toHaveLength(2);
    expect(staff.map((tab) => tab.participant.currentRole)).toEqual(['leader', ...Array(6).fill('follower')]);
    expect(drivers.map((tab) => tab.participant.currentRole)).toEqual(['leader', 'follower']);
  });

  it('события и состояние связи ведущего доходят до каждой вкладки по одному разу', async () => {
    const browser = createBrowser('locks');
    const tabs = [browser.open('staff'), browser.open('staff'), browser.open('staff')];
    await settle();
    const stream = onlyStream(browser);

    stream.connect();
    stream.emit(stockEvent);
    await settle();

    for (const tab of tabs) {
      expect(lastStatus(tab)).toBe('online');
      expect(tab.events).toEqual([stockEvent]);
      expect(tab.resyncs).toBe(0);
    }
  });

  it('новая вкладка сразу узнаёт, что поток на связи, и не перезапрашивает данные зря', async () => {
    const browser = createBrowser('locks');
    browser.open('staff');
    await settle();
    onlyStream(browser).connect();

    const late = browser.open('staff');
    await settle();

    expect(lastStatus(late)).toBe('online');
    expect(late.resyncs).toBe(0);
    expect(browser.openStreams()).toHaveLength(1);
  });

  it('вкладку ведущего закрыли — следующая открывает поток со своим токеном, все перезапрашивают данные', async () => {
    const browser = createBrowser('locks');
    const [first, second, third] = [browser.open('staff'), browser.open('staff'), browser.open('staff')];
    await settle();
    onlyStream(browser).connect();
    await settle();

    first.participant.stop();
    await settle(100);
    const next = onlyStream(browser);
    expect(next.options.token).toBe(second.token);
    expect(lastStatus(third)).toBe('connecting');

    next.connect();
    await settle();
    expect(lastStatus(third)).toBe('online');
    expect([second.resyncs, third.resyncs]).toEqual([1, 1]);
    expect(lastStatus(first)).toBe('idle');
  });

  it('вкладка ведущего упала — замок отпускает браузер, поток подхватывают без ожидания', async () => {
    const browser = createBrowser('locks');
    const [first, second] = [browser.open('staff'), browser.open('staff')];
    await settle();
    onlyStream(browser).connect();
    await settle();

    browser.crash(first);
    await settle(100);

    expect(onlyStream(browser).options.token).toBe(second.token);
    expect(second.participant.currentRole).toBe('leader');
  });

  it('поток ведущего не открылся — проверить токен просит только ведущий; после его выхода поток у другой вкладки', async () => {
    const browser = createBrowser('locks');
    const [first, second] = [browser.open('staff'), browser.open('staff')];
    await settle();

    onlyStream(browser).failOpen();
    await settle();
    expect([first.openFailures, second.openFailures]).toEqual([1, 0]);
    expect(lastStatus(second)).toBe('reconnecting');

    // Зона авторизации получила 401 на проверку и стёрла токен — провайдер останавливает участника.
    first.participant.stop();
    await settle(100);
    expect(onlyStream(browser).options.token).toBe(second.token);
  });

  it('ведущий завис «на связи» — последователь забирает поток, прежний ведущий его закрывает', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const browser = createBrowser('locks');
    const [first, second] = [browser.open('staff'), browser.open('staff')];
    await settle();
    onlyStream(browser).connect();
    await settle();

    await settle(20_000);

    expect(onlyStream(browser).options.token).toBe(second.token);
    expect(first.participant.currentRole).toBe('follower');
    expect(warn).toHaveBeenCalledOnce();
  });

  it('ведущий пересылает часы — последователи его не трогают', async () => {
    const browser = createBrowser('locks');
    browser.open('staff');
    browser.open('staff');
    await settle();
    const stream = onlyStream(browser);
    stream.connect();

    for (let second = 0; second < 60; second += 1) {
      stream.emit(clockEvent);
      await settle(1_000);
    }

    expect(onlyStream(browser)).toBe(stream);
  });

  it('пока ведущий переподключается, тишина законна — поток у него не забирают', async () => {
    const browser = createBrowser('locks');
    browser.open('staff');
    browser.open('staff');
    await settle();
    const stream = onlyStream(browser);
    stream.connect();
    stream.drop();

    await settle(60_000);

    expect(onlyStream(browser)).toBe(stream);
  });

  it('вкладка-последователь проснулась — поток ведущего переподключается сразу', async () => {
    const browser = createBrowser('locks');
    browser.open('staff');
    const follower = browser.open('staff');
    await settle();

    follower.wake();
    await settle();

    expect(onlyStream(browser).wakes).toBe(1);
  });

  it('остановка до выдачи замка (двойной эффект StrictMode) не оставляет лишних соединений', async () => {
    const browser = createBrowser('locks');
    const strict = browser.open('staff');
    strict.participant.stop();
    browser.open('staff');
    await settle();

    expect(browser.openStreams()).toHaveLength(1);
    expect(strict.participant.currentRole).toBe('idle');
  });
});

describe('общий поток событий: запасной пульс (нет Web Locks, страница по http://IP)', () => {
  it('участники, открытые одновременно, выбирают одного ведущего, не открывая лишних соединений', async () => {
    const browser = createBrowser('heartbeat');
    const tabs = Array.from({ length: 5 }, () => browser.open('staff'));
    await settle(3_000);

    expect(browser.openStreams()).toHaveLength(1);
    expect(browser.streamsEverOpened()).toBe(1);
    expect(tabs.filter((tab) => tab.participant.currentRole === 'leader')).toHaveLength(1);
  });

  it('ведущий закрыл вкладку — замена меньше чем за секунду', async () => {
    const browser = createBrowser('heartbeat');
    const [first, second] = [browser.open('staff'), browser.open('staff')];
    await settle(1_000);
    expect(onlyStream(browser).options.token).toBe(first.token);

    first.participant.stop();
    await settle(800);

    expect(onlyStream(browser).options.token).toBe(second.token);
  });

  it('pagehide ведущего — последователи не ждут тишины', async () => {
    const browser = createBrowser('heartbeat');
    const [first, second] = [browser.open('staff'), browser.open('staff')];
    await settle(1_000);

    first.page.dispatchEvent(new Event('pagehide'));
    await settle(800);

    expect(onlyStream(browser).options.token).toBe(second.token);
    expect(first.participant.currentRole).toBe('follower');
  });

  it('ведущий упал молча — замена примерно через 3 с (тишина 2,5 с + выдвижение)', async () => {
    const browser = createBrowser('heartbeat');
    const [first, second] = [browser.open('staff'), browser.open('staff')];
    await settle(1_000);

    browser.crash(first);
    await settle(2_000);
    expect(browser.openStreams()).toHaveLength(0);

    await settle(1_500);
    expect(onlyStream(browser).options.token).toBe(second.token);
  });
});

describe('общий поток событий: без BroadcastChannel', () => {
  it('каждая вкладка держит свой поток, как раньше', async () => {
    const browser = createBrowser('none');
    const [first, second] = [browser.open('staff'), browser.open('staff')];
    await settle();

    const streams = browser.openStreams();
    expect(streams.map((stream) => stream.options.token)).toEqual([first.token, second.token]);
    streams[0]?.connect();
    expect(lastStatus(first)).toBe('online');
    expect(lastStatus(second)).toBe('connecting');
    expect(first.participant.currentRole).toBe('solo');
  });
});
