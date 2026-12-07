/**
 * Маленький Modbus TCP сервер в процессе теста. Разбор кадров написан независимо от
 * кодека адаптера, чтобы симметричная ошибка в кодеке не прошла незамеченной.
 * Поддерживает FC03/FC04/FC05; адреса ≥ maxAddress отвечают исключением ILLEGAL_DATA_ADDRESS.
 */
import { createServer, type AddressInfo, type Server, type Socket } from 'node:net';

export interface ReceivedRequest {
  transactionId: number;
  unitId: number;
  functionCode: number;
  address: number;
}

export class FakeModbusServer {
  /** unitId → (адрес → значение). */
  readonly holding = new Map<number, Map<number, number>>();
  readonly input = new Map<number, Map<number, number>>();
  readonly coils = new Map<number, boolean>();
  readonly requests: ReceivedRequest[] = [];
  /** Не отвечать вовсе (имитация зависшего устройства). */
  silent = false;
  /** Задержка ответа, мс (читается в момент получения запроса). */
  responseDelayMs = 0;
  /** Отвечать по частям — проверка сборки кадров из TCP-потока. */
  fragmentResponses = false;
  connections = 0;
  maxAddress = 1_000;
  private readonly server: Server;
  private readonly sockets = new Set<Socket>();

  constructor() {
    this.server = createServer((socket) => this.accept(socket));
  }

  async listen(): Promise<number> {
    await new Promise<void>((resolve) => this.server.listen(0, '127.0.0.1', resolve));
    return (this.server.address() as AddressInfo).port;
  }

  setHolding(unitId: number, address: number, values: number[]): void {
    const unit = this.holding.get(unitId) ?? new Map<number, number>();
    values.forEach((v, i) => unit.set(address + i, v));
    this.holding.set(unitId, unit);
  }

  setInput(unitId: number, address: number, values: number[]): void {
    const unit = this.input.get(unitId) ?? new Map<number, number>();
    values.forEach((v, i) => unit.set(address + i, v));
    this.input.set(unitId, unit);
  }

  /** Оборвать все соединения (перезагрузка шлюза). */
  dropClients(): void {
    for (const socket of this.sockets) socket.destroy();
  }

  async close(): Promise<void> {
    this.dropClients();
    await new Promise<void>((resolve) => this.server.close(() => resolve()));
  }

  private accept(socket: Socket): void {
    this.connections++;
    this.sockets.add(socket);
    socket.on('close', () => this.sockets.delete(socket));
    socket.on('error', () => socket.destroy());
    let buffer = Buffer.alloc(0);
    socket.on('data', (chunk: Buffer) => {
      buffer = Buffer.concat([buffer, chunk]);
      while (buffer.length >= 7 && buffer.length >= 6 + buffer.readUInt16BE(4)) {
        const length = buffer.readUInt16BE(4);
        const frame = buffer.subarray(0, 6 + length);
        buffer = buffer.subarray(6 + length);
        this.handle(socket, frame);
      }
    });
  }

  private handle(socket: Socket, frame: Buffer): void {
    const transactionId = frame.readUInt16BE(0);
    const unitId = frame.readUInt8(6);
    const functionCode = frame.readUInt8(7);
    const address = frame.readUInt16BE(8);
    const word = frame.readUInt16BE(10);
    this.requests.push({ transactionId, unitId, functionCode, address });
    if (this.silent) return;

    let pdu: Buffer;
    if (functionCode === 0x03 || functionCode === 0x04) {
      if (address + word > this.maxAddress) pdu = Buffer.from([functionCode | 0x80, 0x02]);
      else {
        const table = (functionCode === 0x03 ? this.holding : this.input).get(unitId);
        pdu = Buffer.alloc(2 + word * 2);
        pdu.writeUInt8(functionCode, 0);
        pdu.writeUInt8(word * 2, 1);
        for (let i = 0; i < word; i++) pdu.writeUInt16BE(table?.get(address + i) ?? 0, 2 + i * 2);
      }
    } else if (functionCode === 0x05) {
      this.coils.set(address, word === 0xff00);
      pdu = Buffer.from(frame.subarray(7, 12));
    } else {
      pdu = Buffer.from([functionCode | 0x80, 0x01]);
    }

    const header = Buffer.alloc(7);
    header.writeUInt16BE(transactionId, 0);
    header.writeUInt16BE(0, 2);
    header.writeUInt16BE(pdu.length + 1, 4);
    header.writeUInt8(unitId, 6);
    const response = Buffer.concat([header, pdu]);
    const send = () => {
      if (socket.destroyed) return;
      if (!this.fragmentResponses) {
        socket.write(response);
        return;
      }
      socket.write(response.subarray(0, 4));
      setTimeout(() => !socket.destroyed && socket.write(response.subarray(4)), 5);
    };
    if (this.responseDelayMs > 0) setTimeout(send, this.responseDelayMs);
    else send();
  }
}
