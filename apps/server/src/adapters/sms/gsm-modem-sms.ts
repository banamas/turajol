/**
 * Отправка SMS через GSM-модем на заводе — работает без интернета (нужна только сотовая сеть).
 *
 * Инициализация после каждого (пере)подключения:
 *   AT                  — модем жив
 *   ATE0                — без эха команд
 *   AT+CMGF=1           — текстовый режим
 *   AT+CSCS="UCS2"      — строки в UCS-2 hex (кириллица и казахские буквы)
 *   AT+CSMP=17,167,0,8  — SMS-SUBMIT, срок жизни 24 ч, DCS=8 (UCS-2)
 * Отправка: AT+CMGS="<номер в UCS-2 hex>" → «> » → <текст в UCS-2 hex> Ctrl-Z → +CMGS: <ref> / OK.
 * В режиме UCS2 номер получателя тоже передаётся в UCS-2 hex — так требует 27.005.
 *
 * Длинные сообщения: текстовый режим не умеет склеиваемые SMS, поэтому текст длиннее 70 символов
 * уходит несколькими отдельными SMS с нумерацией «(1/2) …». Если часть не ушла — ошибка,
 * а повтор отправит сообщение заново целиком (лучше дубль, чем потерянная половина).
 */
import { AdapterError } from '../errors';
import type { AdapterLogger, SmsChannel, SmsGateway, SmsMessage, SmsSendResult } from '../types';
import type { BackoffOptions } from '../util/backoff';
import type { Rng } from '../util/random';
import { ReconnectingSocket } from '../util/reconnecting-socket';
import { SerialQueue } from '../util/serial-queue';
import { AtCommandChannel } from './at-channel';
import { encodeUcs2Hex, splitSmsText, UCS2_SINGLE_UNITS } from './sms-text';

const ADAPTER = 'sms:gsm';

export const GSM_INIT_COMMANDS = ['AT', 'ATE0', 'AT+CMGF=1', 'AT+CSCS="UCS2"', 'AT+CSMP=17,167,0,8'] as const;

export interface GsmModemOptions {
  host: string;
  port: number;
  log: AdapterLogger;
  commandTimeoutMs?: number;
  /** Ответ на AT+CMGS ждёт подтверждения сети — бывает и 30–60 с. */
  submitTimeoutMs?: number;
  backoff?: Partial<BackoffOptions>;
  rng?: Rng;
}

export class GsmModemSmsGateway implements SmsGateway {
  readonly kind = 'gsm';
  private readonly socket: ReconnectingSocket;
  private readonly at: AtCommandChannel;
  private readonly sends = new SerialQueue();
  private initialised = false;
  private readonly submitTimeoutMs: number;

  constructor(private readonly options: GsmModemOptions) {
    this.submitTimeoutMs = options.submitTimeoutMs ?? 60_000;
    this.socket = new ReconnectingSocket({
      endpoint: { host: options.host, port: options.port },
      adapter: ADAPTER,
      log: options.log,
      backoff: options.backoff,
      rng: options.rng,
    });
    this.at = new AtCommandChannel(this.socket, options.log, options.commandTimeoutMs);
    // После переподключения модем мог перезагрузиться — настраиваем заново.
    this.socket.onStatus((connected) => {
      if (!connected) this.initialised = false;
    });
  }

  start(): void {
    this.socket.start();
  }

  stop(): void {
    this.socket.stop();
  }

  channel(): SmsChannel {
    return 'gsm';
  }

  send(message: SmsMessage): Promise<SmsSendResult> {
    if (!/^\+\d{10,15}$/.test(message.phone)) {
      return Promise.reject(new AdapterError(ADAPTER, `Phone must be in E.164 format, got "${message.phone}"`, false));
    }
    return this.sends.run(async () => {
      if (!this.initialised) await this.initialise();
      const parts = splitSmsText(message.text, UCS2_SINGLE_UNITS);
      const references: string[] = [];
      for (const part of parts) references.push(await this.submit(message.phone, part));
      return { channel: 'gsm', providerId: references.join(','), parts: parts.length };
    });
  }

  private async initialise(): Promise<void> {
    for (const command of GSM_INIT_COMMANDS) await this.at.run(command);
    this.initialised = true;
    this.options.log.info({ endpoint: this.socket.label }, 'GSM modem initialised');
  }

  private async submit(phone: string, text: string): Promise<string> {
    const response = await this.at.run(`AT+CMGS="${encodeUcs2Hex(phone)}"`, {
      payload: encodeUcs2Hex(text),
      timeoutMs: this.submitTimeoutMs,
    });
    for (const line of response.lines) {
      const reference = /^\+CMGS:\s*(\d+)/.exec(line)?.[1];
      if (reference !== undefined) return reference;
    }
    throw new AdapterError(ADAPTER, 'Modem confirmed SMS without +CMGS reference', true);
  }
}
