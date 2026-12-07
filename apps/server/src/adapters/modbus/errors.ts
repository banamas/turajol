import { AdapterError, type AdapterErrorOptions } from '../errors';

const ADAPTER = 'modbus';

export class ModbusError extends AdapterError {
  constructor(message: string, retryable: boolean, options?: AdapterErrorOptions) {
    super(ADAPTER, message, retryable, options);
  }
}

/** Устройство не ответило вовремя (или запрос не дождался соединения). */
export class ModbusTimeoutError extends ModbusError {
  constructor(message: string) {
    super(message, true);
  }
}

/** Нет соединения или оно оборвалось, пока ждали ответ. */
export class ModbusConnectionError extends ModbusError {
  constructor(message: string, options?: AdapterErrorOptions) {
    super(message, true, options);
  }
}

/** Ответ не по протоколу: битый заголовок, чужая функция, неверная длина. */
export class ModbusProtocolError extends ModbusError {
  constructor(message: string) {
    super(message, true);
  }
}

/** Неверные параметры запроса (адрес, количество, unit id) — ошибка настройки, не связи. */
export class ModbusRequestError extends ModbusError {
  constructor(message: string) {
    super(message, false);
  }
}

const EXCEPTION_NAMES: Readonly<Record<number, string>> = {
  0x01: 'ILLEGAL_FUNCTION',
  0x02: 'ILLEGAL_DATA_ADDRESS',
  0x03: 'ILLEGAL_DATA_VALUE',
  0x04: 'SERVER_DEVICE_FAILURE',
  0x05: 'ACKNOWLEDGE',
  0x06: 'SERVER_DEVICE_BUSY',
  0x08: 'MEMORY_PARITY_ERROR',
  0x0a: 'GATEWAY_PATH_UNAVAILABLE',
  0x0b: 'GATEWAY_TARGET_FAILED_TO_RESPOND',
};

/** Временные состояния устройства/шлюза — запрос стоит повторить. */
const RETRYABLE_EXCEPTIONS = new Set([0x05, 0x06, 0x0b]);

/** Устройство ответило кодом исключения Modbus. */
export class ModbusExceptionError extends ModbusError {
  readonly exceptionName: string;

  constructor(
    readonly functionCode: number,
    readonly exceptionCode: number,
  ) {
    const exceptionName = EXCEPTION_NAMES[exceptionCode] ?? 'UNKNOWN_EXCEPTION';
    super(
      `Modbus exception ${exceptionCode} (${exceptionName}) for function ${functionCode}`,
      RETRYABLE_EXCEPTIONS.has(exceptionCode),
      { details: { functionCode, exceptionCode, exceptionName } },
    );
    this.exceptionName = exceptionName;
  }
}
