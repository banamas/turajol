import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FixedClock } from '../../src/core/clock';
import { ModbusTcpClient } from '../../src/adapters/modbus/modbus-tcp-client';
import { ModbusTcpScaleTerminal } from '../../src/adapters/scale/modbus-scale';
import { SimScaleTerminal } from '../../src/adapters/scale/sim-scale';
import { decodeInt32, planRegisterBlocks } from '../../src/adapters/scale/weight-registers';
import type { ScaleReading } from '../../src/adapters/types';
import { mulberry32 } from '../../src/adapters/util/random';
import { FakeModbusServer } from './fake-modbus-server';
import { createTestLogger, waitFor } from './helpers';

const START = Date.UTC(2026, 10, 29, 3, 0);

describe('SimScaleTerminal', () => {
  let scale: SimScaleTerminal;
  let readings: ScaleReading[];

  beforeEach(() => {
    vi.useFakeTimers({ now: START });
    scale = new SimScaleTerminal({ id: 'wb1', clock: new FixedClock(START), log: createTestLogger(), rng: mulberry32(42) });
    readings = [];
    scale.onReading((r) => readings.push(r));
    scale.start();
  });

  afterEach(() => {
    scale.stop();
    vi.useRealTimers();
  });

  it('пустые весы показывают 0 и стабильны', () => {
    vi.advanceTimersByTime(2_000);
    expect(readings).toHaveLength(20); // 10 Гц
    expect(scale.latest()).toMatchObject({ scaleId: 'wb1', kg: 0, terminalStable: true });
  });

  it('груз нарастает, перелетает цель, затухает и стабилизируется в пределах ±20 кг', () => {
    vi.advanceTimersByTime(1_000);
    scale.placeLoad(38_420);

    vi.advanceTimersByTime(800);
    const midRamp = scale.latest()!;
    expect(midRamp.kg).toBeGreaterThan(0);
    expect(midRamp.kg).toBeLessThan(38_420);
    expect(midRamp.terminalStable).toBe(false);

    vi.advanceTimersByTime(5_200);
    const settled = scale.latest()!;
    expect(Math.abs(settled.kg - 38_420)).toBeLessThanOrEqual(20);
    expect(settled.terminalStable).toBe(true);
    expect(settled.kg % 20).toBe(0); // показания кратны цене деления

    const peak = Math.max(...readings.map((r) => r.kg));
    expect(peak).toBeGreaterThan(38_420 + 100); // заметный перелёт при заезде
    expect(peak).toBeLessThan(38_420 + 600);
  });

  it('последняя секунда после стабилизации держится в пределах одного деления', () => {
    scale.placeLoad(24_310);
    vi.advanceTimersByTime(8_000);
    const lastSecond = readings.slice(-10).map((r) => r.kg);
    expect(Math.max(...lastSecond) - Math.min(...lastSecond)).toBeLessThanOrEqual(20);
    expect(lastSecond.every((kg) => Math.abs(kg - 24_310) <= 20)).toBe(true);
  });

  it('съезд возвращает показания к нулю', () => {
    scale.placeLoad(30_000);
    vi.advanceTimersByTime(6_000);
    scale.removeLoad();
    vi.advanceTimersByTime(6_000);
    expect(scale.latest()).toMatchObject({ kg: 0, terminalStable: true });
  });

  it('дрейф уводит показания при неподвижном грузе', () => {
    scale.placeLoad(20_000);
    vi.advanceTimersByTime(6_000);
    scale.injectFault({ kind: 'drift', kgPerSec: 50 });
    vi.advanceTimersByTime(10_000);
    expect(scale.latest()!.kg).toBeGreaterThanOrEqual(20_400);
    scale.clearFaults();
    vi.advanceTimersByTime(2_000);
    expect(Math.abs(scale.latest()!.kg - 20_000)).toBeLessThanOrEqual(20);
  });

  it('обрыв связи: показаний нет, статус «не в сети»', () => {
    const statuses: boolean[] = [];
    scale.onOnlineChange((online) => statuses.push(online));
    vi.advanceTimersByTime(500);
    scale.injectFault({ kind: 'offline' });
    const count = readings.length;
    vi.advanceTimersByTime(1_000);
    expect(readings).toHaveLength(count);
    expect(scale.isOnline()).toBe(false);
    scale.clearFaults();
    expect(statuses).toEqual([false, true]);
  });

  it('не принимает отрицательную нагрузку', () => {
    expect(() => scale.placeLoad(-1)).toThrow(/Invalid load/);
  });
});

describe('weight registers', () => {
  it('собирает int32 в обоих порядках слов, со знаком', () => {
    expect(decodeInt32(0x0001, 0x86a0, 'high_first', true)).toBe(100_000);
    expect(decodeInt32(0x86a0, 0x0001, 'low_first', true)).toBe(100_000);
    expect(decodeInt32(0xffff, 0xffec, 'high_first', true)).toBe(-20);
    expect(decodeInt32(0xffff, 0xffec, 'high_first', false)).toBe(0xffffffec);
  });

  it('читает вес и состояние одним блоком, если они рядом', () => {
    const base = { weightRegister: 10, wordOrder: 'high_first', signed: true, scaleFactor: 1 } as const;
    expect(planRegisterBlocks({ ...base, stableFlag: null })).toEqual([{ start: 10, count: 2 }]);
    expect(planRegisterBlocks({ ...base, stableFlag: { register: 12, bit: 0 } })).toEqual([{ start: 10, count: 3 }]);
    expect(planRegisterBlocks({ ...base, stableFlag: { register: 200, bit: 0 } })).toEqual([
      { start: 10, count: 2 },
      { start: 200, count: 1 },
    ]);
  });
});

describe('ModbusTcpScaleTerminal', () => {
  let server: FakeModbusServer;
  let client: ModbusTcpClient;
  let scale: ModbusTcpScaleTerminal;

  beforeEach(async () => {
    server = new FakeModbusServer();
    const port = await server.listen();
    client = new ModbusTcpClient({
      host: '127.0.0.1',
      port,
      log: createTestLogger(),
      timeoutMs: 100,
      backoff: { initialMs: 30, maxMs: 100, jitter: 0 },
    });
    client.start();
  });

  afterEach(async () => {
    scale?.stop();
    client.stop();
    await server.close();
  });

  function createScale(stableFlag: { register: number; bit: number } | null): ModbusTcpScaleTerminal {
    scale = new ModbusTcpScaleTerminal({
      id: 'wb2',
      reader: client,
      unitId: 2,
      registerType: 'holding',
      layout: { weightRegister: 0, wordOrder: 'low_first', signed: true, scaleFactor: 10, stableFlag },
      clock: new FixedClock(START),
      log: createTestLogger(),
    });
    return scale;
  }

  it('декодирует вес (порядок слов, множитель) и бит покоя из регистра состояния', async () => {
    // 3842 десятка кг = 38 420 кг; младшее слово первым; бит 1 регистра 2 — «стабильно».
    server.setHolding(2, 0, [3842, 0, 0b10]);
    createScale({ register: 2, bit: 1 });
    await scale.poll();
    expect(scale.latest()).toMatchObject({ scaleId: 'wb2', kg: 38_420, terminalStable: true, at: START });
    expect(scale.isOnline()).toBe(true);

    server.setHolding(2, 2, [0b01]);
    await scale.poll();
    expect(scale.latest()!.terminalStable).toBe(false);
  });

  it('опрашивает ~10 Гц и после трёх сбоев подряд сообщает «не в сети»', async () => {
    server.setHolding(2, 0, [100, 0]);
    createScale(null);
    const statuses: boolean[] = [];
    scale.onOnlineChange((online) => statuses.push(online));
    let count = 0;
    scale.onReading(() => count++);
    scale.start();
    await waitFor(() => count >= 5);
    expect(scale.latest()!.kg).toBe(1_000);

    server.silent = true;
    await waitFor(() => !scale.isOnline(), 3_000);
    server.silent = false;
    await waitFor(() => scale.isOnline(), 3_000);
    expect(statuses).toEqual([true, false, true]);
  });
});
