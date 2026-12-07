/**
 * Клиент Modbus TCP без зависимостей (node:net): весовые терминалы, модули реле, шлюзы RS-485.
 *
 * Решения:
 *  - Запросы идут строго по одному. Дешёвые шлюзы RS-485 → TCP и многие терминалы не держат
 *    несколько транзакций сразу; очередь заодно сохраняет порядок команд реле.
 *  - Тайм-аут считается с момента вызова: он покрывает и ожидание в очереди/соединения,
 *    поэтому вызывающий всегда знает верхнюю границу задержки.
 *  - Ответ сопоставляется по transaction id; запоздавший ответ на брошенный запрос игнорируется.
 *  - Обрыв во время ожидания ответа — ModbusConnectionError (команда могла выполниться —
 *    решать вызывающему). Неотправленные запросы ждут переподключения в пределах своего тайм-аута.
 *  - Несколько тайм-аутов подряд при живом TCP — признак зависшего шлюза: рвём соединение.
 */
import type { AdapterLogger, Unsubscribe } from '../types';
import type { BackoffOptions } from '../util/backoff';
import type { Rng } from '../util/random';
import { ReconnectingSocket } from '../util/reconnecting-socket';
import {
  ModbusConnectionError,
  ModbusProtocolError,
  ModbusTimeoutError,
} from './errors';
import {
  assertEchoResponse,
  assertUnitId,
  encodeFrame,
  exceptionFromPdu,
  FrameDecoder,
  FUNCTION_CODES,
  parseDiscreteInputsResponse,
  parseRegistersResponse,
  readDiscreteInputsPdu,
  readRegistersPdu,
  writeSingleCoilPdu,
  type ModbusFrame,
  type RegisterFunctionCode,
} from './frame';

export interface ModbusTcpClientOptions {
  host: string;
  port: number;
  log: AdapterLogger;
  /** Тайм-аут запроса по умолчанию, мс. */
  timeoutMs?: number;
  connectTimeoutMs?: number;
  backoff?: Partial<BackoffOptions>;
  /** Сколько тайм-аутов подряд терпеть до принудительного переподключения. */
  maxConsecutiveTimeouts?: number;
  rng?: Rng;
}

interface PendingRequest {
  readonly transactionId: number;
  readonly unitId: number;
  readonly pdu: Buffer;
  readonly functionCode: number;
  readonly resolve: (pdu: Buffer) => void;
  readonly reject: (err: Error) => void;
  timer: NodeJS.Timeout | null;
}

export class ModbusTcpClient {
  private readonly socket: ReconnectingSocket;
  private readonly decoder = new FrameDecoder();
  private readonly queue: PendingRequest[] = [];
  private inFlight: PendingRequest | null = null;
  private nextTransactionId = 1;
  private consecutiveTimeouts = 0;
  private running = false;
  private readonly timeoutMs: number;
  private readonly maxConsecutiveTimeouts: number;
  private readonly log: AdapterLogger;

  constructor(options: ModbusTcpClientOptions) {
    this.timeoutMs = options.timeoutMs ?? 1_000;
    this.maxConsecutiveTimeouts = options.maxConsecutiveTimeouts ?? 3;
    this.log = options.log;
    this.socket = new ReconnectingSocket({
      endpoint: { host: options.host, port: options.port },
      adapter: 'modbus',
      log: options.log,
      connectTimeoutMs: options.connectTimeoutMs,
      backoff: options.backoff,
      rng: options.rng,
    });
    this.socket.onData((chunk) => this.handleData(chunk));
    this.socket.onStatus((connected) => (connected ? this.handleConnected() : this.handleDisconnected()));
  }

  get endpoint(): string {
    return this.socket.label;
  }

  /** Подключиться и дальше держать соединение (с переподключением). */
  start(): void {
    this.running = true;
    this.socket.start();
  }

  /** Закрыть соединение; все ожидающие запросы отклоняются. */
  stop(): void {
    this.running = false;
    this.socket.stop();
    const abandoned = [...this.queue.splice(0), ...(this.inFlight ? [this.inFlight] : [])];
    this.inFlight = null;
    for (const request of abandoned) this.fail(request, new ModbusConnectionError('Modbus client stopped'));
  }

  isConnected(): boolean {
    return this.socket.isConnected();
  }

  onConnectionChange(listener: (connected: boolean) => void): Unsubscribe {
    return this.socket.onStatus(listener);
  }

  /** FC03: значения регистров 0..65535. */
  readHoldingRegisters(unitId: number, address: number, quantity: number, timeoutMs?: number): Promise<number[]> {
    return this.readRegisters(FUNCTION_CODES.readHoldingRegisters, unitId, address, quantity, timeoutMs);
  }

  /** FC04: многие терминалы отдают вес во входных регистрах. */
  readInputRegisters(unitId: number, address: number, quantity: number, timeoutMs?: number): Promise<number[]> {
    return this.readRegisters(FUNCTION_CODES.readInputRegisters, unitId, address, quantity, timeoutMs);
  }

  /** FC02: дискретные входы модуля (петля, ИК-луч): true — вход замкнут. */
  async readDiscreteInputs(unitId: number, address: number, quantity: number, timeoutMs?: number): Promise<boolean[]> {
    const response = await this.request(unitId, readDiscreteInputsPdu(address, quantity), timeoutMs);
    return parseDiscreteInputsResponse(response, quantity);
  }

  /** FC05: включить/выключить катушку (дискретный выход). */
  async writeSingleCoil(unitId: number, address: number, value: boolean, timeoutMs?: number): Promise<void> {
    const pdu = writeSingleCoilPdu(address, value);
    const response = await this.request(unitId, pdu, timeoutMs);
    assertEchoResponse(response, pdu);
  }

  private async readRegisters(
    functionCode: RegisterFunctionCode,
    unitId: number,
    address: number,
    quantity: number,
    timeoutMs: number | undefined,
  ): Promise<number[]> {
    const response = await this.request(unitId, readRegistersPdu(functionCode, address, quantity), timeoutMs);
    return parseRegistersResponse(response, functionCode, quantity);
  }

  private request(unitId: number, pdu: Buffer, timeoutMs = this.timeoutMs): Promise<Buffer> {
    assertUnitId(unitId);
    if (!this.running) return Promise.reject(new ModbusConnectionError('Modbus client is not started'));
    return new Promise((resolve, reject) => {
      const request: PendingRequest = {
        transactionId: this.allocateTransactionId(),
        unitId,
        pdu,
        functionCode: pdu.readUInt8(0),
        resolve,
        reject,
        timer: null,
      };
      request.timer = setTimeout(() => this.handleTimeout(request), timeoutMs);
      this.queue.push(request);
      this.pump();
    });
  }

  private allocateTransactionId(): number {
    const id = this.nextTransactionId;
    this.nextTransactionId = (id % 0xffff) + 1;
    return id;
  }

  /** Отправить следующий запрос, если линия свободна и соединение есть. */
  private pump(): void {
    if (this.inFlight || !this.socket.isConnected()) return;
    const next = this.queue.shift();
    if (!next) return;
    this.inFlight = next;
    try {
      this.socket.write(encodeFrame(next.transactionId, next.unitId, next.pdu));
    } catch (err) {
      this.inFlight = null;
      this.fail(next, new ModbusConnectionError('Failed to send Modbus request', { cause: err }));
      this.pump();
    }
  }

  private handleData(chunk: Buffer): void {
    let frames: ModbusFrame[];
    try {
      frames = this.decoder.push(chunk);
    } catch (err) {
      this.decoder.reset();
      this.log.warn({ err, endpoint: this.endpoint }, 'Modbus stream out of sync');
      this.socket.dropConnection('protocol error');
      return;
    }
    for (const frame of frames) this.handleFrame(frame);
  }

  private handleFrame(frame: ModbusFrame): void {
    const request = this.inFlight;
    if (!request || frame.transactionId !== request.transactionId) {
      // Запоздавший ответ на запрос, который уже отвалился по тайм-ауту.
      this.log.warn({ endpoint: this.endpoint, transactionId: frame.transactionId }, 'unexpected Modbus response ignored');
      return;
    }
    this.inFlight = null;
    this.consecutiveTimeouts = 0;
    const exception = exceptionFromPdu(frame.pdu, request.functionCode);
    if (exception) this.fail(request, exception);
    else if (frame.pdu.readUInt8(0) !== request.functionCode) {
      this.fail(request, new ModbusProtocolError(`Response function ${frame.pdu.readUInt8(0)} does not match request`));
    } else this.succeed(request, frame.pdu);
    this.pump();
  }

  private handleTimeout(request: PendingRequest): void {
    request.timer = null;
    const wasSent = this.inFlight === request;
    if (wasSent) {
      this.inFlight = null;
      this.consecutiveTimeouts++;
    } else {
      const index = this.queue.indexOf(request);
      if (index >= 0) this.queue.splice(index, 1);
    }
    const reason = wasSent ? 'no response from device' : 'no connection to device';
    this.fail(request, new ModbusTimeoutError(`Modbus request timed out: ${reason} (${this.endpoint})`));
    if (this.consecutiveTimeouts >= this.maxConsecutiveTimeouts) {
      this.consecutiveTimeouts = 0;
      this.socket.dropConnection(`${this.maxConsecutiveTimeouts} timeouts in a row`);
    } else {
      this.pump();
    }
  }

  private handleConnected(): void {
    this.decoder.reset();
    this.consecutiveTimeouts = 0;
    this.pump();
  }

  private handleDisconnected(): void {
    this.decoder.reset();
    const request = this.inFlight;
    if (!request) return;
    this.inFlight = null;
    this.fail(request, new ModbusConnectionError('Connection lost while waiting for Modbus response'));
  }

  private succeed(request: PendingRequest, pdu: Buffer): void {
    if (request.timer) clearTimeout(request.timer);
    request.resolve(pdu);
  }

  private fail(request: PendingRequest, err: Error): void {
    if (request.timer) clearTimeout(request.timer);
    request.reject(err);
  }
}
