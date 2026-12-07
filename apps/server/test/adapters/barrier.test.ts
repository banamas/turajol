import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FixedClock } from '../../src/core/clock';
import { HttpRelayBarrier } from '../../src/adapters/barrier/http-relay-barrier';
import { ModbusCoilBarrier, type CoilWriter } from '../../src/adapters/barrier/modbus-coil-barrier';
import { SimBarrier } from '../../src/adapters/barrier/sim-barrier';
import { ModbusLaneDetectors } from '../../src/adapters/barrier/modbus-lane-detectors';
import { TimedBarrier } from '../../src/adapters/barrier/timed-barrier';
import { AdapterError } from '../../src/adapters/errors';
import type { BarrierStateChange, LaneDetectorState, LaneDetectors, LaneSensors } from '../../src/adapters/types';
import type { FetchFn } from '../../src/adapters/util/http';
import { createTestLogger } from './helpers';

describe('SimBarrier', () => {
  let barrier: SimBarrier;
  let changes: BarrierStateChange[];
  const path = () => changes.map((c) => `${c.state}:${c.cause}`);

  beforeEach(() => {
    vi.useFakeTimers();
    barrier = new SimBarrier({ id: 'gate1', clock: new FixedClock(77), log: createTestLogger() });
    changes = [];
    barrier.onStateChange((c) => changes.push(c));
  });

  afterEach(() => {
    barrier.stop();
    vi.useRealTimers();
  });

  it('открывается за 1,2 с и закрывается после проезда (луч ~2 с перекрыт, стрела ждёт)', async () => {
    const opened = barrier.open();
    await vi.advanceTimersByTimeAsync(0);
    expect(barrier.state()).toBe('opening');
    await vi.advanceTimersByTimeAsync(1_200);
    await opened;
    expect(barrier.state()).toBe('open');

    barrier.passage();
    await vi.advanceTimersByTimeAsync(1_999);
    expect(barrier.state()).toBe('open'); // машина под стрелой — опускать нельзя
    expect(barrier.sensors().irBeamBlocked).toBe(true);
    await vi.advanceTimersByTimeAsync(1);
    expect(barrier.state()).toBe('closing');
    await vi.advanceTimersByTimeAsync(1_200);
    expect(path()).toEqual(['opening:command', 'open:travel_done', 'closing:passage', 'closed:travel_done']);
    expect(changes[0]).toMatchObject({ barrierId: 'gate1', prev: 'closed', at: 77 });
  });

  it('закрывается сам через 20 с, если никто не проехал', async () => {
    void barrier.open();
    await vi.advanceTimersByTimeAsync(1_200 + 19_999);
    expect(barrier.state()).toBe('open');
    await vi.advanceTimersByTimeAsync(1 + 1_200);
    expect(barrier.state()).toBe('closed');
    expect(path()).toContain('closing:auto_close');
  });

  it('повторный open() продлевает ожидание проезда', async () => {
    void barrier.open();
    await vi.advanceTimersByTimeAsync(1_200 + 15_000);
    await barrier.open();
    await vi.advanceTimersByTimeAsync(15_000);
    expect(barrier.state()).toBe('open');
  });

  it('водитель ждёт, пока стрела поднимется до конца, и только потом едет', async () => {
    void barrier.open();
    await vi.advanceTimersByTimeAsync(500);
    barrier.passage();
    expect(barrier.sensors().irBeamBlocked).toBe(false);
    await vi.advanceTimersByTimeAsync(700);
    expect(barrier.sensors()).toMatchObject({ irBeamBlocked: true, trafficLight: 'green' });
    await vi.advanceTimersByTimeAsync(2_000 + 1_200);
    expect(path()).toEqual(['opening:command', 'open:travel_done', 'closing:passage', 'closed:travel_done']);
  });

  it('датчики полосы: петля с триггера камеры до проезда, луч ~2 с, зелёный — пока пропущенная машина не уехала', async () => {
    const seen: LaneSensors[] = [];
    barrier.onSensorsChange((s) => seen.push(s));
    const at = () => barrier.sensors();
    expect(at()).toEqual({ loopOccupied: false, irBeamBlocked: false, trafficLight: 'red', controllerOnline: true });

    barrier.vehicleArrived(); // машина встала у шлагбаума — сработала камера
    expect(at()).toMatchObject({ loopOccupied: true, irBeamBlocked: false, trafficLight: 'red' });
    void barrier.open();
    await vi.advanceTimersByTimeAsync(600);
    expect(at().trafficLight).toBe('red'); // стрела ещё идёт
    await vi.advanceTimersByTimeAsync(600);
    expect(at().trafficLight).toBe('green');

    barrier.passage();
    expect(at()).toMatchObject({ loopOccupied: true, irBeamBlocked: true, trafficLight: 'green' });
    await vi.advanceTimersByTimeAsync(2_000);
    expect(at()).toMatchObject({ loopOccupied: false, irBeamBlocked: false, trafficLight: 'red' });
    await vi.advanceTimersByTimeAsync(1_200);
    expect(barrier.state()).toBe('closed');

    const sequence = seen.map((s) => `${s.loopOccupied ? 'L' : '-'}${s.irBeamBlocked ? 'B' : '-'}:${s.trafficLight}`);
    // Машина уехала — красный сразу, а не после того, как стрела пойдёт вниз.
    expect(sequence).toEqual(['L-:red', 'L-:green', 'LB:green', '--:red']);
  });

  it('машина отъехала к будке охраны — петля свободна, стрела закрыта', () => {
    barrier.vehicleArrived();
    barrier.vehicleLeft();
    expect(barrier.sensors()).toMatchObject({ loopOccupied: false, irBeamBlocked: false, trafficLight: 'red' });
  });

  it('следующая машина встаёт на петлю только после того, как предыдущая проехала', async () => {
    barrier.vehicleArrived();
    void barrier.open();
    await vi.advanceTimersByTimeAsync(1_200);
    barrier.passage();
    barrier.vehicleArrived(); // вторая подъехала, пока первая под стрелой
    await vi.advanceTimersByTimeAsync(2_000);
    expect(barrier.sensors().loopOccupied).toBe(false); // первая проехала — стрела закрывается
    expect(barrier.state()).toBe('closing');
    await vi.advanceTimersByTimeAsync(1_500);
    expect(barrier.sensors().loopOccupied).toBe(true);
  });

  it('две машины пропущены подряд: стрела ждёт обе, вторая едет за первой, каждый проезд виден', async () => {
    barrier.vehicleArrived();
    void barrier.open(); // первая
    await vi.advanceTimersByTimeAsync(600);
    void barrier.open(); // вторая — камера прочитала её, пока стрела поднималась
    await vi.advanceTimersByTimeAsync(600);
    barrier.passage();
    barrier.passage(); // вторая тронулась сразу за первой
    await vi.advanceTimersByTimeAsync(2_000);
    expect(barrier.sensors()).toMatchObject({ loopOccupied: false, irBeamBlocked: false, trafficLight: 'green' });
    expect(barrier.state()).toBe('open'); // первая проехала, вторая ещё нет
    await vi.advanceTimersByTimeAsync(1_000);
    expect(barrier.sensors().irBeamBlocked).toBe(true);
    await vi.advanceTimersByTimeAsync(2_000 + 1_200);
    expect(path()).toEqual(['opening:command', 'open:travel_done', 'closing:passage', 'closed:travel_done']);
  });

  it('физика ускоряется вместе с демо: при k = 4 луч перекрыт 0,5 с реального времени', async () => {
    const fast = new SimBarrier({ id: 'g', clock: new FixedClock(0), log: createTestLogger(), lane: { timeScale: () => 4 } });
    void fast.open();
    await vi.advanceTimersByTimeAsync(1_200);
    fast.passage();
    expect(fast.sensors().irBeamBlocked).toBe(true);
    await vi.advanceTimersByTimeAsync(500);
    expect(fast.sensors().irBeamBlocked).toBe(false);
    fast.stop();
  });

  it('open() во время закрытия разворачивает стрелу (безопасность)', async () => {
    void barrier.open();
    await vi.advanceTimersByTimeAsync(1_200);
    const closed = barrier.close();
    await vi.advanceTimersByTimeAsync(600);
    const reopened = barrier.open();
    await vi.advanceTimersByTimeAsync(1_200);
    await reopened;
    expect(barrier.state()).toBe('open');
    expect(path()).toEqual(['opening:command', 'open:travel_done', 'closing:command', 'opening:command', 'open:travel_done']);
    // Ожидающий close() дождётся следующего закрытия (здесь — автоматического).
    await vi.advanceTimersByTimeAsync(20_000 + 1_200);
    await expect(closed).resolves.toBeUndefined();
  });

  it('препятствие под стрелой: машина проехала, а стрела ждёт, пока его уберут; петля свободна', async () => {
    barrier.vehicleArrived();
    void barrier.open();
    await vi.advanceTimersByTimeAsync(1_200);
    barrier.passage();
    await vi.advanceTimersByTimeAsync(500);
    barrier.setObstacle(true); // за машиной упал груз / прошёл человек
    await vi.advanceTimersByTimeAsync(1_500); // машина уехала, препятствие держит стрелу
    expect(barrier.state()).toBe('open');
    // Стрела поднята, но водителю ехать нельзя: пропущенная машина уже уехала.
    expect(barrier.sensors()).toMatchObject({ irBeamBlocked: true, loopOccupied: false, trafficLight: 'red' });
    await vi.advanceTimersByTimeAsync(25_000); // автозакрытие тоже прошло
    expect(barrier.state()).toBe('open');
    expect(barrier.sensors().trafficLight).toBe('red');

    barrier.setObstacle(false);
    await vi.advanceTimersByTimeAsync(1_200);
    expect(barrier.state()).toBe('closed');
    expect(barrier.sensors().irBeamBlocked).toBe(false);
  });

  it('препятствие под опускающейся стрелой — стрела разворачивается вверх', async () => {
    void barrier.open();
    await vi.advanceTimersByTimeAsync(1_200);
    void barrier.close();
    await vi.advanceTimersByTimeAsync(400);
    expect(barrier.state()).toBe('closing');
    barrier.setObstacle(true);
    await vi.advanceTimersByTimeAsync(1_200 + 30_000);
    expect(path()).toContain('opening:safety');
    expect(barrier.state()).toBe('open');
    barrier.setObstacle(false);
    await vi.advanceTimersByTimeAsync(1_200);
    expect(barrier.state()).toBe('closed');
  });

  it('новый день: препятствия под стрелой нет', () => {
    barrier.setObstacle(true);
    barrier.resetLane();
    expect(barrier.sensors().irBeamBlocked).toBe(false);
  });

  it('stop() отклоняет ожидающих', async () => {
    const opened = barrier.open().catch((err: unknown) => err);
    await vi.advanceTimersByTimeAsync(100);
    barrier.stop();
    expect(await opened).toBeInstanceOf(AdapterError);
  });
});

describe('HttpRelayBarrier', () => {
  afterEach(() => vi.useRealTimers());

  it('шлёт команды на URL реле и уходит в офлайн при отказе', async () => {
    vi.useFakeTimers();
    const calls: Array<{ url: string; body: unknown }> = [];
    let relayUp = true;
    const fetchFn: FetchFn = async (input, init) => {
      if (!relayUp) throw new TypeError('fetch failed');
      calls.push({ url: String(input), body: JSON.parse(String(init?.body)) });
      return new Response('ok');
    };
    const barrier = new HttpRelayBarrier({
      id: 'gate1',
      url: 'http://relay.local/{gateId}/{action}',
      clock: new FixedClock(0),
      log: createTestLogger(),
      fetchFn,
    });

    const opened = barrier.open();
    await vi.advanceTimersByTimeAsync(1_200);
    await opened;
    expect(calls).toEqual([{ url: 'http://relay.local/gate1/open', body: { gateId: 'gate1', action: 'open' } }]);
    expect(barrier.isOnline()).toBe(true);

    barrier.passage();
    await vi.advanceTimersByTimeAsync(1_200);
    expect(calls[1]!.url).toBe('http://relay.local/gate1/close');

    relayUp = false;
    await expect(barrier.open()).rejects.toMatchObject({ retryable: true });
    expect(barrier.isOnline()).toBe(false);
    expect(barrier.state()).toBe('closed');
    barrier.stop();
  });
});

describe('ModbusCoilBarrier', () => {
  afterEach(() => vi.useRealTimers());

  it('держит катушку включённой, пока стрела открыта', async () => {
    vi.useFakeTimers();
    const writes: Array<[number, number, boolean]> = [];
    const writer: CoilWriter = {
      writeSingleCoil: async (unitId, address, value) => {
        writes.push([unitId, address, value]);
      },
    };
    const barrier = new ModbusCoilBarrier({
      id: 'gate1',
      writer,
      target: { unitId: 3, coil: 4 },
      clock: new FixedClock(0),
      log: createTestLogger(),
    });
    void barrier.open();
    await vi.advanceTimersByTimeAsync(1_200);
    barrier.passage();
    await vi.advanceTimersByTimeAsync(1_200);
    expect(writes).toEqual([
      [3, 4, true],
      [3, 4, false],
    ]);
    expect(barrier.state()).toBe('closed');
    barrier.stop();
  });
});

/** Входы полосы, которые тест переключает сам (как дискретные входы контроллера). */
class ManualDetectors implements LaneDetectors {
  constructor(readonly hasIrBeam = true) {}

  private state: LaneDetectorState | null = { loopOccupied: false, irBeamBlocked: false };
  private readonly listeners = new Set<(state: LaneDetectorState | null) => void>();

  read(): LaneDetectorState | null {
    return this.state;
  }

  onChange(listener: (state: LaneDetectorState | null) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  start(): void {}

  stop(): void {}

  set(state: LaneDetectorState | null): void {
    this.state = state;
    for (const l of this.listeners) l(state);
  }
}

describe('TimedBarrier с датчиками полосы', () => {
  let detectors: ManualDetectors;
  let barrier: TimedBarrier;
  let changes: BarrierStateChange[];
  const path = () => changes.map((c) => `${c.state}:${c.cause}`);
  const lane = (loopOccupied: boolean, irBeamBlocked: boolean) => detectors.set({ loopOccupied, irBeamBlocked });

  beforeEach(() => {
    vi.useFakeTimers();
    detectors = new ManualDetectors();
    barrier = new TimedBarrier({
      id: 'gate1',
      kind: 'modbus_coil',
      actuator: { open: () => Promise.resolve(), close: () => Promise.resolve() },
      clock: new FixedClock(0),
      log: createTestLogger(),
      detectors,
    });
    changes = [];
    barrier.onStateChange((c) => changes.push(c));
  });

  afterEach(() => {
    barrier.stop();
    vi.useRealTimers();
  });

  it('команда «закрыть» ждёт, пока ИК-луч свободен', async () => {
    void barrier.open();
    await vi.advanceTimersByTimeAsync(1_200);
    lane(true, true);
    const closed = barrier.close();
    await vi.advanceTimersByTimeAsync(10_000);
    expect(barrier.state()).toBe('open');
    lane(true, false); // луч свободен, петля ещё занята прицепом
    await vi.advanceTimersByTimeAsync(1_200);
    await closed;
    expect(barrier.state()).toBe('closed');
  });

  it('автозакрытие через 20 с не опускает стрелу на машину', async () => {
    void barrier.open();
    await vi.advanceTimersByTimeAsync(1_200 + 19_000);
    lane(false, true); // машина встала под стрелой
    await vi.advanceTimersByTimeAsync(5_000);
    expect(barrier.state()).toBe('open');
    lane(false, false);
    await vi.advanceTimersByTimeAsync(1_200);
    expect(path()).toContain('closing:passage');
    expect(barrier.state()).toBe('closed');
  });

  it('луч перекрыли во время закрытия — стрела разворачивается и закрывается после проезда', async () => {
    void barrier.open();
    await vi.advanceTimersByTimeAsync(1_200);
    void barrier.close();
    await vi.advanceTimersByTimeAsync(500);
    lane(true, true);
    expect(barrier.state()).toBe('opening');
    await vi.advanceTimersByTimeAsync(1_200);
    expect(barrier.state()).toBe('open');
    lane(false, false);
    await vi.advanceTimersByTimeAsync(1_200);
    expect(path()).toEqual([
      'opening:command',
      'open:travel_done',
      'closing:command',
      'opening:safety',
      'open:travel_done',
      'closing:passage',
      'closed:travel_done',
    ]);
  });

  it('проезд по датчикам: петля и луч освободились при поднятой стреле — закрыть, не дожидаясь 20 с', async () => {
    lane(true, false);
    void barrier.open();
    await vi.advanceTimersByTimeAsync(1_200);
    lane(true, true);
    lane(true, false); // просвет между тягачом и прицепом — ещё не проезд
    expect(barrier.state()).toBe('open');
    lane(false, false);
    await vi.advanceTimersByTimeAsync(1_200);
    expect(path()).toEqual(['opening:command', 'open:travel_done', 'closing:passage', 'closed:travel_done']);
  });

  it('машину отогнали с петли к будке — это не проезд: стрела ждёт её (или 20 с)', async () => {
    lane(true, false);
    void barrier.open();
    await vi.advanceTimersByTimeAsync(1_200);
    lane(false, false);
    await vi.advanceTimersByTimeAsync(5_000);
    expect(barrier.state()).toBe('open');
  });

  it('полоса без ИК-луча — проезд по освобождению петли', async () => {
    barrier.stop();
    detectors = new ManualDetectors(false);
    barrier = new TimedBarrier({
      id: 'gate1',
      kind: 'http_relay',
      actuator: { open: () => Promise.resolve(), close: () => Promise.resolve() },
      clock: new FixedClock(0),
      log: createTestLogger(),
      detectors,
    });
    lane(true, false);
    void barrier.open();
    await vi.advanceTimersByTimeAsync(1_200);
    lane(false, false);
    await vi.advanceTimersByTimeAsync(1_200);
    expect(barrier.state()).toBe('closed');
  });

  it('машина уехала, а препятствие держит стрелу поднятой — светофор красный, стрела открыта', async () => {
    const lights: string[] = [];
    barrier.onSensorsChange((s) => lights.push(s.trafficLight));
    lane(true, false);
    void barrier.open();
    await vi.advanceTimersByTimeAsync(1_200);
    expect(barrier.sensors().trafficLight).toBe('green');
    lane(true, true); // машина под стрелой
    lane(false, true); // уехала с петли, а луч перекрыт: за ней препятствие
    expect(barrier.state()).toBe('open');
    expect(barrier.sensors()).toMatchObject({ loopOccupied: false, irBeamBlocked: true, trafficLight: 'red' });
    await vi.advanceTimersByTimeAsync(25_000);
    expect(barrier.state()).toBe('open'); // на препятствие не опускаем
    expect(barrier.sensors().trafficLight).toBe('red');
    // Светофор за всё время: красный (стрела закрыта) → зелёный → красный, без возврата к зелёному.
    expect(lights.filter((light, i) => light !== lights[i - 1])).toEqual(['red', 'green', 'red']);

    lane(false, false); // убрали
    await vi.advanceTimersByTimeAsync(1_200);
    expect(barrier.state()).toBe('closed');
  });

  it('препятствие скрыло проезды двух машин: убрали — стрела закрывается сразу, а не через 20 с', async () => {
    lane(true, true); // под стрелой уже препятствие, первая машина на петле
    void barrier.open();
    await vi.advanceTimersByTimeAsync(1_200);
    lane(false, true); // первая уехала — луч держит препятствие, проезд не виден
    lane(true, true); // вторая подъехала
    await barrier.open();
    lane(false, true); // и тоже уехала
    expect(barrier.state()).toBe('open');
    lane(false, false); // препятствие убрали
    await vi.advanceTimersByTimeAsync(1_200);
    expect(barrier.state()).toBe('closed');
    expect(path()).toContain('closing:passage');
  });

  it('под стрелой препятствие — следующей пропущенной машине красный, пока его не уберут', async () => {
    lane(true, false);
    void barrier.open();
    await vi.advanceTimersByTimeAsync(1_200);
    lane(true, true);
    lane(false, true); // первая уехала, под стрелой остался упавший груз
    lane(true, true); // вторая встала на петлю
    await barrier.open();
    expect(barrier.sensors()).toMatchObject({ loopOccupied: true, irBeamBlocked: true, trafficLight: 'red' });
    lane(true, false); // груз убрали
    expect(barrier.sensors().trafficLight).toBe('green');
  });

  it('обычный проезд: зелёный, пока машина у стоп-линии; уехала — красный; две пропущенные — зелёный обеим', async () => {
    lane(true, false);
    void barrier.open();
    await vi.advanceTimersByTimeAsync(1_200);
    expect(barrier.sensors().trafficLight).toBe('green');
    lane(true, true);
    expect(barrier.sensors().trafficLight).toBe('green');
    lane(false, false);
    expect(barrier.sensors().trafficLight).toBe('red');
    await vi.advanceTimersByTimeAsync(1_200);
    expect(barrier.state()).toBe('closed');

    // Две машины подряд: первая уехала — вторая ещё у стоп-линии, ей зелёный.
    lane(true, false);
    void barrier.open();
    void barrier.open();
    await vi.advanceTimersByTimeAsync(1_200);
    lane(true, true);
    lane(false, false);
    expect(barrier.sensors().trafficLight).toBe('green');
    lane(true, false);
    lane(true, true);
    lane(false, false);
    expect(barrier.sensors().trafficLight).toBe('red');
  });

  it('машину отогнали с петли к будке — не уехала: зелёный ждёт её', async () => {
    lane(true, false);
    void barrier.open();
    await vi.advanceTimersByTimeAsync(1_200);
    lane(false, false);
    expect(barrier.sensors().trafficLight).toBe('green');
  });

  it('нет связи с модулем входов — контроллер «не в сети», петля и луч свободны', () => {
    detectors.set(null);
    expect(barrier.sensors()).toEqual({ loopOccupied: false, irBeamBlocked: false, trafficLight: 'red', controllerOnline: false });
  });
});

describe('ModbusLaneDetectors', () => {
  it('читает петлю и луч одним запросом FC02, с инверсией нормально замкнутого контакта', async () => {
    let inputs = [false, true, true];
    const requests: Array<[number, number, number]> = [];
    const detectors = new ModbusLaneDetectors({
      reader: {
        readDiscreteInputs: async (unitId, address, quantity) => {
          requests.push([unitId, address, quantity]);
          return inputs.slice(address - 10, address - 10 + quantity);
        },
      },
      layout: { unitId: 4, loop: { address: 10, invert: false }, irBeam: { address: 12, invert: true } },
      log: createTestLogger(),
    });
    const seen: Array<LaneDetectorState | null> = [];
    detectors.onChange((s) => seen.push(s));
    await detectors.poll();
    expect(requests).toEqual([[4, 10, 3]]);
    expect(detectors.read()).toEqual({ loopOccupied: false, irBeamBlocked: false }); // вход 12 замкнут = луч цел

    inputs = [true, true, false];
    await detectors.poll();
    expect(detectors.read()).toEqual({ loopOccupied: true, irBeamBlocked: true });
    await detectors.poll();
    expect(seen).toHaveLength(2); // без изменений — без события
  });

  it('три сбоя подряд — нет связи (null)', async () => {
    const detectors = new ModbusLaneDetectors({
      reader: { readDiscreteInputs: async () => Promise.reject(new Error('timeout')) },
      layout: { unitId: 1, loop: { address: 0, invert: false }, irBeam: null },
      log: createTestLogger(),
    });
    const seen: Array<LaneDetectorState | null> = [];
    detectors.onChange((s) => seen.push(s));
    await detectors.poll();
    await detectors.poll();
    expect(seen).toEqual([]);
    await detectors.poll();
    expect(detectors.read()).toBeNull();
  });
});
