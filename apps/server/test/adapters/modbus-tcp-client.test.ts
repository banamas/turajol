import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  ModbusConnectionError,
  ModbusExceptionError,
  ModbusRequestError,
  ModbusTimeoutError,
} from '../../src/adapters/modbus/errors';
import { encodeFrame, FrameDecoder } from '../../src/adapters/modbus/frame';
import { ModbusTcpClient } from '../../src/adapters/modbus/modbus-tcp-client';
import { FakeModbusServer } from './fake-modbus-server';
import { createTestLogger, waitFor } from './helpers';

describe('FrameDecoder', () => {
  it('собирает кадр из кусков и разбирает несколько кадров из одного куска', () => {
    const decoder = new FrameDecoder();
    const a = encodeFrame(7, 1, Buffer.from([0x03, 0x02, 0x12, 0x34]));
    const b = encodeFrame(8, 2, Buffer.from([0x05, 0x00, 0x01, 0xff, 0x00]));
    expect(decoder.push(a.subarray(0, 5))).toEqual([]);
    const frames = decoder.push(Buffer.concat([a.subarray(5), b]));
    expect(frames.map((f) => [f.transactionId, f.unitId, f.pdu.toString('hex')])).toEqual([
      [7, 1, '03021234'],
      [8, 2, '050001ff00'],
    ]);
  });

  it('бросает на чужом protocol id — поток рассинхронизирован', () => {
    const frame = encodeFrame(1, 1, Buffer.from([0x03, 0x00]));
    frame.writeUInt16BE(5, 2);
    expect(() => new FrameDecoder().push(frame)).toThrow(/protocol id/);
  });
});

describe('ModbusTcpClient', () => {
  let server: FakeModbusServer;
  let port: number;
  let client: ModbusTcpClient;

  beforeEach(async () => {
    server = new FakeModbusServer();
    port = await server.listen();
  });

  afterEach(async () => {
    client?.stop();
    await server.close();
  });

  function startClient(options: { timeoutMs?: number; maxConsecutiveTimeouts?: number } = {}): ModbusTcpClient {
    client = new ModbusTcpClient({
      host: '127.0.0.1',
      port,
      log: createTestLogger(),
      backoff: { initialMs: 30, maxMs: 200, jitter: 0 },
      ...options,
    });
    client.start();
    return client;
  }

  it('читает holding (FC03) и input (FC04) регистры, ожидая подключения', async () => {
    server.setHolding(1, 100, [0x1234, 0xabcd]);
    server.setInput(1, 10, [42]);
    startClient();
    // Запрос до установки соединения ждёт его в пределах тайм-аута.
    await expect(client.readHoldingRegisters(1, 100, 2)).resolves.toEqual([0x1234, 0xabcd]);
    await expect(client.readInputRegisters(1, 10, 1)).resolves.toEqual([42]);
    expect(server.requests.map((r) => r.functionCode)).toEqual([0x03, 0x04]);
  });

  it('собирает ответ, пришедший по частям', async () => {
    server.setHolding(3, 0, [1, 2, 3]);
    server.fragmentResponses = true;
    startClient();
    await expect(client.readHoldingRegisters(3, 0, 3)).resolves.toEqual([1, 2, 3]);
  });

  it('пишет катушку (FC05) и проверяет эхо', async () => {
    startClient();
    await client.writeSingleCoil(1, 5, true);
    expect(server.coils.get(5)).toBe(true);
    await client.writeSingleCoil(1, 5, false);
    expect(server.coils.get(5)).toBe(false);
  });

  it('выполняет параллельные запросы строго по одному с разными transaction id', async () => {
    server.setHolding(1, 0, [10, 20, 30]);
    startClient();
    const values = await Promise.all([0, 1, 2].map((i) => client.readHoldingRegisters(1, i, 1)));
    expect(values).toEqual([[10], [20], [30]]);
    const ids = server.requests.map((r) => r.transactionId);
    expect(new Set(ids).size).toBe(3);
  });

  it('превращает исключение устройства в типизированную ошибку', async () => {
    startClient();
    const error = await client.readHoldingRegisters(1, 5_000, 2).catch((err: unknown) => err);
    expect(error).toBeInstanceOf(ModbusExceptionError);
    expect(error).toMatchObject({ exceptionCode: 2, exceptionName: 'ILLEGAL_DATA_ADDRESS', retryable: false });
  });

  it('отвергает неверные параметры до отправки', async () => {
    startClient();
    await expect(client.readHoldingRegisters(1, 0, 126)).rejects.toBeInstanceOf(ModbusRequestError);
    await expect(client.readHoldingRegisters(300, 0, 1)).rejects.toBeInstanceOf(ModbusRequestError);
    expect(server.requests).toHaveLength(0);
  });

  it('без start() запросы отклоняются', async () => {
    client = new ModbusTcpClient({ host: '127.0.0.1', port, log: createTestLogger() });
    await expect(client.readHoldingRegisters(1, 0, 1)).rejects.toBeInstanceOf(ModbusConnectionError);
  });

  it('отваливается по тайм-ауту и игнорирует запоздавший ответ', async () => {
    server.setHolding(1, 0, [111]);
    server.setHolding(1, 1, [222]);
    startClient({ timeoutMs: 100 });
    await client.readHoldingRegisters(1, 0, 1); // соединение установлено

    server.responseDelayMs = 250;
    const late = client.readHoldingRegisters(1, 0, 1).catch((err: unknown) => err);
    expect(await late).toBeInstanceOf(ModbusTimeoutError);

    server.responseDelayMs = 0;
    // Ответ на первый запрос придёт позже ответа на второй — его нужно отбросить по transaction id.
    await expect(client.readHoldingRegisters(1, 1, 1, 400)).resolves.toEqual([222]);
    await new Promise((resolve) => setTimeout(resolve, 200));
    await expect(client.readHoldingRegisters(1, 1, 1)).resolves.toEqual([222]);
  });

  it('переподключается после обрыва с экспоненциальной паузой', async () => {
    server.setHolding(1, 0, [7]);
    startClient();
    const statuses: boolean[] = [];
    client.onConnectionChange((connected) => statuses.push(connected));
    await client.readHoldingRegisters(1, 0, 1);

    server.dropClients();
    await waitFor(() => statuses.includes(false));
    await expect(client.readHoldingRegisters(1, 0, 1, 2_000)).resolves.toEqual([7]);
    expect(statuses).toEqual([true, false, true]);
    expect(server.connections).toBe(2);
  });

  it('после нескольких тайм-аутов подряд рвёт «зависшее» соединение', async () => {
    startClient({ timeoutMs: 80, maxConsecutiveTimeouts: 2 });
    await client.readHoldingRegisters(1, 0, 1);
    server.silent = true;
    await expect(client.readHoldingRegisters(1, 0, 1)).rejects.toBeInstanceOf(ModbusTimeoutError);
    await expect(client.readHoldingRegisters(1, 0, 1)).rejects.toBeInstanceOf(ModbusTimeoutError);
    server.silent = false;
    await waitFor(() => server.connections === 2);
    await expect(client.readHoldingRegisters(1, 0, 1, 1_000)).resolves.toEqual([0]);
  });

  it('stop() отклоняет ожидающие запросы', async () => {
    startClient({ timeoutMs: 5_000 });
    await client.readHoldingRegisters(1, 0, 1);
    server.silent = true;
    const pending = client.readHoldingRegisters(1, 0, 1).catch((err: unknown) => err);
    await waitFor(() => server.requests.length === 2);
    client.stop();
    expect(await pending).toBeInstanceOf(ModbusConnectionError);
  });
});
