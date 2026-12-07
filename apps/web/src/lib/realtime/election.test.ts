import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { HeartbeatElection, LEADER_TIMEOUT_MS, LockElection, type ElectionHandlers } from './election';
import { FakeBroadcastHub, FakeLockRegistry } from './fakes';

const LOCK = 'tz.sse.v1.staff.leader';

/** Журнал выборов: кто когда стал ведущим и кто уступил. */
function recorder(log: string[], id: string): ElectionHandlers {
  return {
    onElected: () => log.push(`${id}+`),
    onDeposed: () => log.push(`${id}-`),
  };
}

const settle = (ms = 50) => vi.advanceTimersByTimeAsync(ms);

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

describe('LockElection', () => {
  it('остановленный до выдачи замка участник не становится ведущим и не держит очередь', async () => {
    const locks = new FakeLockRegistry();
    const log: string[] = [];
    const first = new LockElection(locks.forTab('a'), LOCK, recorder(log, 'a'));
    const second = new LockElection(locks.forTab('b'), LOCK, recorder(log, 'b'));

    first.start();
    first.stop();
    second.start();
    await settle();

    expect(log).toEqual(['b+']);
    expect(locks.holderOf(LOCK)).toBe('b');
  });

  it('перехват: прежний ведущий уступает раньше, чем новый откроет поток, и снова встаёт в очередь', async () => {
    const locks = new FakeLockRegistry();
    const log: string[] = [];
    const first = new LockElection(locks.forTab('a'), LOCK, recorder(log, 'a'));
    const second = new LockElection(locks.forTab('b'), LOCK, recorder(log, 'b'));
    first.start();
    second.start();
    await settle();

    second.takeOver();
    await settle();
    expect(log).toEqual(['a+', 'a-', 'b+']);
    expect(locks.holderOf(LOCK)).toBe('b');

    second.stop();
    await settle();
    expect(log).toEqual(['a+', 'a-', 'b+', 'a+']);
    expect(locks.holderOf(LOCK)).toBe('a');
  });

  it('ведущий не перехватывает сам у себя', async () => {
    const locks = new FakeLockRegistry();
    const log: string[] = [];
    const only = new LockElection(locks.forTab('a'), LOCK, recorder(log, 'a'));
    only.start();
    await settle();

    only.takeOver();
    await settle();

    expect(log).toEqual(['a+']);
  });
});

describe('HeartbeatElection', () => {
  function create(hub: FakeBroadcastHub, log: string[], id: string, page: EventTarget | null = null) {
    return new HeartbeatElection({
      openChannel: hub.forTab(id),
      name: LOCK,
      handlers: recorder(log, id),
      id,
      page,
      random: () => 0.999,
    });
  }

  it('одновременное выдвижение: ведущим становится ровно один, проигравший не открывал поток', async () => {
    const hub = new FakeBroadcastHub();
    const log: string[] = [];
    const elections = ['c', 'a', 'b'].map((id) => create(hub, log, id));
    elections.forEach((election) => election.start());
    await settle(2_000);

    expect(log).toEqual(['a+']);
  });

  it('запоздалый пульс ушедшего ведущего не отменяет выборы; старый уступает раньше, чем новый откроет поток', async () => {
    const hub = new FakeBroadcastHub();
    const log: string[] = [];
    const page = new EventTarget();
    create(hub, log, 'a', page).start();
    await settle(1_000);
    create(hub, log, 'b').start();
    await settle(1_000);

    // Страница ушла в bfcache, но успевает отправить ещё пульс — последователь не должен ждать тишины.
    page.dispatchEvent(new Event('pagehide'));
    await settle(1_000);

    expect(log).toEqual(['a+', 'a-', 'b+']);
  });

  it('новый участник слышит действующего ведущего и не выдвигается', async () => {
    const hub = new FakeBroadcastHub();
    const log: string[] = [];
    create(hub, log, 'b').start();
    await settle(1_000);
    create(hub, log, 'a').start(); // меньший id, но ведущий уже есть
    await settle(LEADER_TIMEOUT_MS * 3);

    expect(log).toEqual(['b+']);
  });
});
