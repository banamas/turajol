/**
 * Канал AT-команд к GSM-модему через TCP-мост последовательного порта (ser2net в режиме raw,
 * Moxa NPort, USR-TCP232 и т. п.).
 *
 * Протокол (3GPP TS 27.005/27.007):
 *  - команда завершается \r; ответ — строки, разделённые \r\n, и финальный код:
 *    OK | ERROR | +CMS ERROR: <n> | +CME ERROR: <n>;
 *  - AT+CMGS сначала отвечает приглашением «> » (без перевода строки) — после него шлём
 *    текст и Ctrl-Z (0x1A); Esc (0x1B) отменяет ввод;
 *  - незапрошенные сообщения модема (URC: +CMTI, RING, +CREG …) могут прийти в любой момент —
 *    их не смешиваем с ответом на команду.
 * Команды строго по одной: модем не понимает параллельных команд.
 */
import { AdapterError } from '../errors';
import type { AdapterLogger } from '../types';
import type { ReconnectingSocket } from '../util/reconnecting-socket';
import { SerialQueue } from '../util/serial-queue';

const ADAPTER = 'sms:gsm';
const CTRL_Z = '\x1a';
const ESC = '\x1b';
const URC_PREFIXES = ['+CMTI:', '+CMT:', '+CDS:', '+CDSI:', '+CREG:', '+CGREG:', '+CUSD:', '+CIEV:', 'RING', '^'];
const FINAL_ERROR = /^(ERROR|\+CM[ES] ERROR:.*)$/;
const PROMPT = /(?:^|\n)> ?/;

export class AtCommandError extends AdapterError {
  constructor(
    readonly command: string,
    readonly response: string,
  ) {
    // Ошибки отправки SMS почти всегда сетевые (нет регистрации, перегрузка) — стоит повторить позже.
    super(ADAPTER, `Modem rejected "${command}": ${response}`, true, { details: { command, response } });
  }
}

export interface AtResponse {
  /** Строки ответа между командой и финальным OK (без эха и URC). */
  lines: string[];
}

export interface AtCommandOptions {
  timeoutMs?: number;
  /** Данные после приглашения «> » (AT+CMGS); Ctrl-Z добавляется автоматически. */
  payload?: string;
}

interface ActiveCommand {
  command: string;
  payload: string | null;
  stage: 'prompt' | 'final';
  lines: string[];
  resolve: (response: AtResponse) => void;
  reject: (err: Error) => void;
  timer: NodeJS.Timeout;
}

export class AtCommandChannel {
  private buffer = '';
  private active: ActiveCommand | null = null;
  private readonly queue = new SerialQueue();

  constructor(
    private readonly transport: ReconnectingSocket,
    private readonly log: AdapterLogger,
    private readonly defaultTimeoutMs = 5_000,
  ) {
    transport.onData((chunk) => this.handleData(chunk.toString('latin1')));
    transport.onStatus((connected) => {
      this.buffer = '';
      if (!connected) this.finish(new AdapterError(ADAPTER, 'Modem connection lost during command', true));
    });
  }

  run(command: string, options: AtCommandOptions = {}): Promise<AtResponse> {
    return this.queue.run(() => this.execute(command, options));
  }

  private async execute(command: string, options: AtCommandOptions): Promise<AtResponse> {
    const timeoutMs = options.timeoutMs ?? this.defaultTimeoutMs;
    await this.transport.waitForConnection(timeoutMs);
    return new Promise((resolve, reject) => {
      this.active = {
        command,
        payload: options.payload ?? null,
        stage: options.payload === undefined ? 'final' : 'prompt',
        lines: [],
        resolve,
        reject,
        timer: setTimeout(() => this.handleTimeout(), timeoutMs),
      };
      try {
        this.transport.write(`${command}\r`);
      } catch (err) {
        this.finish(err instanceof Error ? err : new AdapterError(ADAPTER, String(err), true));
      }
    });
  }

  private handleData(text: string): void {
    this.buffer += text;
    this.consumePrompt();
    let newline = this.buffer.search(/[\r\n]/);
    while (newline >= 0) {
      const line = this.buffer.slice(0, newline).trim();
      this.buffer = this.buffer.slice(newline + 1);
      if (line !== '') this.handleLine(line);
      this.consumePrompt();
      newline = this.buffer.search(/[\r\n]/);
    }
  }

  /** Приглашение «> » приходит без перевода строки — ищем его в буфере отдельно. */
  private consumePrompt(): void {
    const active = this.active;
    if (!active || active.stage !== 'prompt' || active.payload === null) return;
    const match = PROMPT.exec(this.buffer);
    if (!match) return;
    this.buffer = this.buffer.slice(match.index + match[0].length);
    active.stage = 'final';
    this.transport.write(active.payload + CTRL_Z);
  }

  private handleLine(line: string): void {
    const active = this.active;
    if (URC_PREFIXES.some((prefix) => line.startsWith(prefix))) return; // входящие SMS читаются отдельно
    if (!active) {
      this.log.warn({ line }, 'unexpected modem output ignored');
      return;
    }
    if (line === active.command) return; // эхо, если модем ещё не принял ATE0
    if (line === 'OK') this.finish(null);
    else if (FINAL_ERROR.test(line)) this.finish(new AtCommandError(active.command, line));
    else active.lines.push(line);
  }

  private handleTimeout(): void {
    const active = this.active;
    if (!active) return;
    // Модем мог застрять в режиме ввода текста — Esc возвращает его в командный режим.
    if (active.stage === 'prompt' && this.transport.isConnected()) this.transport.write(ESC);
    this.finish(new AdapterError(ADAPTER, `Modem did not answer "${active.command}" in time`, true));
  }

  private finish(error: Error | null): void {
    const active = this.active;
    if (!active) return;
    this.active = null;
    clearTimeout(active.timer);
    if (error) active.reject(error);
    else active.resolve({ lines: active.lines });
  }
}
