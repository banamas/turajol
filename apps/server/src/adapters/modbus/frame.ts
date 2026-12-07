/**
 * Кодек Modbus TCP: заголовок MBAP и PDU функций, которые нужны заводу.
 *
 * MBAP (7 байт): transaction id (2) | protocol id = 0 (2) | length = 1 + |PDU| (2) | unit id (1).
 * Все многобайтовые поля — big-endian.
 */
import { ModbusExceptionError, ModbusProtocolError, ModbusRequestError } from './errors';

export const FUNCTION_CODES = {
  readDiscreteInputs: 0x02,
  readHoldingRegisters: 0x03,
  readInputRegisters: 0x04,
  writeSingleCoil: 0x05,
} as const;

export type RegisterFunctionCode = typeof FUNCTION_CODES.readHoldingRegisters | typeof FUNCTION_CODES.readInputRegisters;

const MBAP_HEADER_BYTES = 7;
/** Максимальный PDU по спецификации — 253 байта, плюс unit id. */
const MAX_MBAP_LENGTH = 254;
const MAX_REGISTERS_PER_READ = 125;
const MAX_BITS_PER_READ = 2_000;
const COIL_ON = 0xff00;
const COIL_OFF = 0x0000;
const EXCEPTION_FLAG = 0x80;

export interface ModbusFrame {
  transactionId: number;
  unitId: number;
  pdu: Buffer;
}

export function encodeFrame(transactionId: number, unitId: number, pdu: Buffer): Buffer {
  const header = Buffer.alloc(MBAP_HEADER_BYTES);
  header.writeUInt16BE(transactionId, 0);
  header.writeUInt16BE(0, 2);
  header.writeUInt16BE(pdu.length + 1, 4);
  header.writeUInt8(unitId, 6);
  return Buffer.concat([header, pdu]);
}

/** Собирает кадры из TCP-потока: кадр может прийти по частям или несколько кадров — одним куском. */
export class FrameDecoder {
  private buffer: Buffer = Buffer.alloc(0);

  /** Бросает ModbusProtocolError, если поток рассинхронизирован (соединение надо разорвать). */
  push(chunk: Buffer): ModbusFrame[] {
    this.buffer = this.buffer.length === 0 ? chunk : Buffer.concat([this.buffer, chunk]);
    const frames: ModbusFrame[] = [];
    while (this.buffer.length >= MBAP_HEADER_BYTES) {
      const protocolId = this.buffer.readUInt16BE(2);
      const length = this.buffer.readUInt16BE(4);
      if (protocolId !== 0) throw new ModbusProtocolError(`Unexpected MBAP protocol id ${protocolId}`);
      if (length < 2 || length > MAX_MBAP_LENGTH) throw new ModbusProtocolError(`Invalid MBAP length ${length}`);
      const frameBytes = 6 + length;
      if (this.buffer.length < frameBytes) break;
      frames.push({
        transactionId: this.buffer.readUInt16BE(0),
        unitId: this.buffer.readUInt8(6),
        pdu: Buffer.from(this.buffer.subarray(MBAP_HEADER_BYTES, frameBytes)),
      });
      this.buffer = this.buffer.subarray(frameBytes);
    }
    return frames;
  }

  reset(): void {
    this.buffer = Buffer.alloc(0);
  }
}

export function assertUnitId(unitId: number): void {
  if (!Number.isInteger(unitId) || unitId < 0 || unitId > 255) {
    throw new ModbusRequestError(`Unit id must be 0..255, got ${unitId}`);
  }
}

function assertAddress(address: number): void {
  if (!Number.isInteger(address) || address < 0 || address > 0xffff) {
    throw new ModbusRequestError(`Address must be 0..65535, got ${address}`);
  }
}

export function readRegistersPdu(functionCode: RegisterFunctionCode, address: number, quantity: number): Buffer {
  assertAddress(address);
  if (!Number.isInteger(quantity) || quantity < 1 || quantity > MAX_REGISTERS_PER_READ) {
    throw new ModbusRequestError(`Register quantity must be 1..${MAX_REGISTERS_PER_READ}, got ${quantity}`);
  }
  if (address + quantity > 0x10000) throw new ModbusRequestError('Register range exceeds address space');
  const pdu = Buffer.alloc(5);
  pdu.writeUInt8(functionCode, 0);
  pdu.writeUInt16BE(address, 1);
  pdu.writeUInt16BE(quantity, 3);
  return pdu;
}

/** FC02: чтение дискретных входов (петля, ИК-луч, концевики). */
export function readDiscreteInputsPdu(address: number, quantity: number): Buffer {
  assertAddress(address);
  if (!Number.isInteger(quantity) || quantity < 1 || quantity > MAX_BITS_PER_READ) {
    throw new ModbusRequestError(`Input quantity must be 1..${MAX_BITS_PER_READ}, got ${quantity}`);
  }
  if (address + quantity > 0x10000) throw new ModbusRequestError('Input range exceeds address space');
  const pdu = Buffer.alloc(5);
  pdu.writeUInt8(FUNCTION_CODES.readDiscreteInputs, 0);
  pdu.writeUInt16BE(address, 1);
  pdu.writeUInt16BE(quantity, 3);
  return pdu;
}

export function writeSingleCoilPdu(address: number, value: boolean): Buffer {
  assertAddress(address);
  const pdu = Buffer.alloc(5);
  pdu.writeUInt8(FUNCTION_CODES.writeSingleCoil, 0);
  pdu.writeUInt16BE(address, 1);
  pdu.writeUInt16BE(value ? COIL_ON : COIL_OFF, 3);
  return pdu;
}

/** Код исключения из ответа или null, если ответ штатный. */
export function exceptionFromPdu(pdu: Buffer, functionCode: number): ModbusExceptionError | null {
  if (pdu.length < 2 || pdu.readUInt8(0) !== (functionCode | EXCEPTION_FLAG)) return null;
  return new ModbusExceptionError(functionCode, pdu.readUInt8(1));
}

export function parseRegistersResponse(pdu: Buffer, functionCode: RegisterFunctionCode, quantity: number): number[] {
  if (pdu.readUInt8(0) !== functionCode) {
    throw new ModbusProtocolError(`Expected function ${functionCode}, got ${pdu.readUInt8(0)}`);
  }
  const byteCount = pdu.length >= 2 ? pdu.readUInt8(1) : -1;
  if (byteCount !== quantity * 2 || pdu.length !== 2 + byteCount) {
    throw new ModbusProtocolError(`Register response has ${byteCount} data bytes, expected ${quantity * 2}`);
  }
  const values: number[] = [];
  for (let i = 0; i < quantity; i++) values.push(pdu.readUInt16BE(2 + i * 2));
  return values;
}

/** Биты упакованы по 8 в байт, младший бит — первый вход; хвост последнего байта — нули. */
export function parseDiscreteInputsResponse(pdu: Buffer, quantity: number): boolean[] {
  if (pdu.readUInt8(0) !== FUNCTION_CODES.readDiscreteInputs) {
    throw new ModbusProtocolError(`Expected function ${FUNCTION_CODES.readDiscreteInputs}, got ${pdu.readUInt8(0)}`);
  }
  const expectedBytes = Math.ceil(quantity / 8);
  const byteCount = pdu.length >= 2 ? pdu.readUInt8(1) : -1;
  if (byteCount !== expectedBytes || pdu.length !== 2 + byteCount) {
    throw new ModbusProtocolError(`Discrete input response has ${byteCount} data bytes, expected ${expectedBytes}`);
  }
  const bits: boolean[] = [];
  for (let i = 0; i < quantity; i++) bits.push(((pdu.readUInt8(2 + (i >> 3)) >> (i & 7)) & 1) === 1);
  return bits;
}

/** Ответ на запись катушки — эхо запроса. */
export function assertEchoResponse(response: Buffer, request: Buffer): void {
  if (!response.equals(request)) {
    throw new ModbusProtocolError(`Unexpected echo ${response.toString('hex')} for ${request.toString('hex')}`);
  }
}
