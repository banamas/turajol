/**
 * Датчики весовой платформы: шесть тензодатчиков (сумма = вес на табло), раскладка по осям машины,
 * ИК-лучи въезда и выезда, регистры Modbus-терминала.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { VEHICLE_TYPES } from '@tz/shared';
import { CELL_COUNT, UNIFORM_LOAD, axleLayoutFor, cellShares } from '../../src/adapters/scale/axle-loads';
import { ModbusTcpClient } from '../../src/adapters/modbus/modbus-tcp-client';
import { ModbusTcpScaleTerminal } from '../../src/adapters/scale/modbus-scale';
import { PLATFORM_BEAM_MS, SimScaleTerminal } from '../../src/adapters/scale/sim-scale';
import { planRegisterBlocks } from '../../src/adapters/scale/weight-registers';
import type { ScaleReading } from '../../src/adapters/types';
import { mulberry32 } from '../../src/adapters/util/random';
import { FixedClock } from '../../src/core/clock';
import { FakeModbusServer } from './fake-modbus-server';
import { createTestLogger } from './helpers';

const START = Date.UTC(2026, 10, 29, 3, 0);
const sum = (values: readonly number[]) => values.reduce((a, b) => a + b, 0);

describe('раскладка по тензодатчикам', () => {
  it('доли всегда в сумме 1 — при любом типе машины и положении на платформе', () => {
    for (const type of VEHICLE_TYPES) {
      for (const laden of [true, false]) {
        for (const shift of [-6, -3, 0, 3, 6]) {
          const shares = cellShares(axleLayoutFor(type, laden), shift);
          expect(shares).toHaveLength(CELL_COUNT);
          expect(sum(shares)).toBeCloseTo(1, 9);
          expect(Math.min(...shares)).toBeGreaterThanOrEqual(0);
        }
      }
    }
  });

  it('самосвал: передняя ось (~30 %) у выезда, задняя тележка (~70 %) ближе к середине', () => {
    const shares = cellShares(axleLayoutFor('dump_truck', true));
    const pairs = [0, 1, 2].map((i) => shares[2 * i]! + shares[2 * i + 1]!);
    // Машина в центре: тележка между въездом и стыком модулей и на стыке, передняя ось — между стыком и выездом.
    expect(pairs[1]).toBeGreaterThan(pairs[0]!);
    expect(pairs[1]).toBeGreaterThan(pairs[2]!);
    expect(shares[0]).toBeGreaterThan(shares[1]!); // левый датчик пары чуть нагружен больше
  });

  it('цементовоз: тележка полуприцепа (63 %) нагружает въезд сильнее, чем тягач — выезд', () => {
    const shares = cellShares(axleLayoutFor('cement_tanker', true));
    const entry = shares[0]! + shares[1]!;
    const exit = shares[4]! + shares[5]!;
    expect(entry).toBeGreaterThan(exit);
  });
});

describe('SimScaleTerminal: датчики платформы', () => {
  let scale: SimScaleTerminal;
  let readings: ScaleReading[];

  beforeEach(() => {
    vi.useFakeTimers({ now: START });
    scale = new SimScaleTerminal({ id: 'wb1', clock: new FixedClock(START), log: createTestLogger(), rng: mulberry32(7) });
    readings = [];
    scale.onReading((r) => readings.push(r));
    scale.start();
  });

  afterEach(() => {
    scale.stop();
    vi.useRealTimers();
  });

  it('сумма шести датчиков совпадает с весом на табло, раскладка — по осям самосвала', () => {
    const axles = axleLayoutFor('dump_truck', true);
    scale.placeLoad(38_420, axles);
    vi.advanceTimersByTime(8_000);
    const last = scale.latest()!;
    expect(last.terminalStable).toBe(true);
    const cells = last.platform!.cellsKg;
    expect(cells).toHaveLength(6);
    expect(Math.abs(sum(cells) - last.kg)).toBeLessThanOrEqual(60);
    const expected = cellShares(axles).map((s) => s * 38_420);
    cells.forEach((kg, i) => expect(Math.abs(kg - expected[i]!)).toBeLessThan(60));
    // Каждое показание после стабилизации согласовано с табло, а не только последнее.
    for (const r of readings.slice(-20)) expect(Math.abs(sum(r.platform!.cellsKg) - r.kg)).toBeLessThanOrEqual(80);
  });

  it('луч въезда перекрыт ~1,2 с при заезде, луч выезда — при съезде, потом оба свободны', () => {
    vi.advanceTimersByTime(1_000);
    expect(scale.latest()!.platform).toMatchObject({ entryBeamBlocked: false, exitBeamBlocked: false });

    scale.placeLoad(24_000, axleLayoutFor('cement_tanker', true));
    vi.advanceTimersByTime(PLATFORM_BEAM_MS - 100);
    expect(scale.latest()!.platform).toMatchObject({ entryBeamBlocked: true, exitBeamBlocked: false });
    vi.advanceTimersByTime(200);
    expect(scale.latest()!.platform).toMatchObject({ entryBeamBlocked: false, exitBeamBlocked: false });

    vi.advanceTimersByTime(6_000);
    scale.removeLoad();
    vi.advanceTimersByTime(PLATFORM_BEAM_MS - 100);
    expect(scale.latest()!.platform).toMatchObject({ entryBeamBlocked: false, exitBeamBlocked: true });
    vi.advanceTimersByTime(200);
    expect(scale.latest()!.platform).toMatchObject({ entryBeamBlocked: false, exitBeamBlocked: false });

    vi.advanceTimersByTime(5_000);
    const empty = scale.latest()!;
    expect(Math.abs(sum(empty.platform!.cellsKg))).toBeLessThanOrEqual(40);
  });

  it('догрузка без съезда лучей не перекрывает; неисправность «колесо на краю» держит луч', () => {
    scale.placeLoad(14_000, UNIFORM_LOAD);
    vi.advanceTimersByTime(6_000);
    scale.placeLoad(30_000, UNIFORM_LOAD);
    vi.advanceTimersByTime(300);
    expect(scale.latest()!.platform).toMatchObject({ entryBeamBlocked: false, exitBeamBlocked: false });

    scale.injectFault({ kind: 'beam_blocked', beam: 'exit' });
    vi.advanceTimersByTime(10_000);
    expect(scale.latest()!.platform).toMatchObject({ entryBeamBlocked: false, exitBeamBlocked: true });
    scale.clearFaults();
    vi.advanceTimersByTime(200);
    expect(scale.latest()!.platform!.exitBeamBlocked).toBe(false);
  });

  it('колесо на краю: луч въезда перекрыт, на табло меньше (часть задней тележки на земле); проехал — полный вес', () => {
    const axles = axleLayoutFor('dump_truck', true);
    scale.injectFault({ kind: 'axle_off', beam: 'entry' });
    scale.placeLoad(36_000, axles);
    vi.advanceTimersByTime(8_000);
    const edge = scale.latest()!;
    expect(edge.platform).toMatchObject({ entryBeamBlocked: true, exitBeamBlocked: false });
    // Задняя ось самосвала — 35 % массы, половина её — на земле: на табло ≈ 36 000 × 0,825.
    expect(Math.abs(edge.kg - 29_700)).toBeLessThanOrEqual(60);
    expect(Math.abs(sum(edge.platform!.cellsKg) - edge.kg)).toBeLessThanOrEqual(60);
    // Машина стоит у края въезда — датчики въезда нагружены сильнее датчиков выезда.
    const cells = edge.platform!.cellsKg;
    expect(cells[0]! + cells[1]!).toBeGreaterThan(cells[4]! + cells[5]!);

    scale.clearFault('axle_off');
    vi.advanceTimersByTime(6_000);
    const full = scale.latest()!;
    expect(full.platform).toMatchObject({ entryBeamBlocked: false, exitBeamBlocked: false });
    expect(Math.abs(full.kg - 36_000)).toBeLessThanOrEqual(40);
    expect(full.terminalStable).toBe(true);
  });

  it('обрыв связи и восстановление по одной неисправности, не трогая остальные', () => {
    const online: boolean[] = [];
    scale.onOnlineChange((o) => online.push(o));
    scale.injectFault({ kind: 'offset', kg: 100 });
    scale.injectFault({ kind: 'offline' });
    const before = readings.length;
    vi.advanceTimersByTime(2_000);
    expect(readings.length).toBe(before); // терминал молчит
    scale.clearFault('offline');
    vi.advanceTimersByTime(2_000);
    expect(online).toEqual([false, true]);
    expect(scale.latest()!.kg).toBeGreaterThanOrEqual(80); // сдвиг нуля остался
  });

  it('сдвиг нуля (пульт-«подкрутка») виден и в датчиках', () => {
    scale.injectFault({ kind: 'offset', kg: 120 });
    vi.advanceTimersByTime(3_000);
    const r = scale.latest()!;
    expect(r.kg).toBeGreaterThanOrEqual(100);
    expect(Math.abs(sum(r.platform!.cellsKg) - 120)).toBeLessThanOrEqual(40);
  });
});

describe('ModbusTcpScaleTerminal: регистры датчиков платформы', () => {
  let server: FakeModbusServer;
  let client: ModbusTcpClient;
  let scale: ModbusTcpScaleTerminal | null = null;

  beforeEach(async () => {
    server = new FakeModbusServer();
    const port = await server.listen();
    client = new ModbusTcpClient({ host: '127.0.0.1', port, log: createTestLogger(), timeoutMs: 200 });
    client.start();
  });

  afterEach(async () => {
    scale?.stop();
    client.stop();
    await server.close();
  });

  const layout = { weightRegister: 0, wordOrder: 'high_first', signed: true, scaleFactor: 1, stableFlag: null } as const;

  it('датчики и лучи читаются одним блоком с весом; отрицательный датчик — знаковое 16-битное', async () => {
    const platform = { cells: { register: 4, count: 6, scaleFactor: 10 }, beams: { register: 10, entryBit: 0, exitBit: 1 } };
    expect(planRegisterBlocks(layout, platform)).toEqual([{ start: 0, count: 11 }]);
    server.setHolding(1, 0, [0, 24_000]);
    server.setHolding(1, 4, [600, 590, 610, 600, 0xffff, 0]);
    server.setHolding(1, 10, [0b10]);
    scale = new ModbusTcpScaleTerminal({
      id: 'wb1',
      reader: client,
      unitId: 1,
      registerType: 'holding',
      layout,
      platform,
      clock: new FixedClock(START),
      log: createTestLogger(),
    });
    await scale.poll();
    expect(scale.latest()).toMatchObject({
      kg: 24_000,
      platform: { cellsKg: [6_000, 5_900, 6_100, 6_000, -10, 0], entryBeamBlocked: false, exitBeamBlocked: true },
    });
  });

  it('регистры датчиков не настроены — датчиков платформы нет (null)', async () => {
    server.setHolding(1, 0, [0, 1_000]);
    scale = new ModbusTcpScaleTerminal({
      id: 'wb1',
      reader: client,
      unitId: 1,
      registerType: 'holding',
      layout,
      clock: new FixedClock(START),
      log: createTestLogger(),
    });
    await scale.poll();
    expect(scale.latest()).toMatchObject({ kg: 1_000, platform: null });
  });
});
