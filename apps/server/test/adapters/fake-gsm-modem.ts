/**
 * Поддельный GSM-модем за TCP-мостом (как ser2net в режиме raw). Ведёт себя как SIM800/Huawei:
 * эхо команд до ATE0, приглашение «> » без перевода строки после AT+CMGS, текст до Ctrl-Z,
 * ответ +CMGS: <ref> и OK; может вставить незапрошенное +CMTI посреди ответа.
 */
import { createServer, type AddressInfo, type Server, type Socket } from 'node:net';

export interface ReceivedSms {
  phoneHex: string;
  textHex: string;
}

export class FakeGsmModem {
  readonly commands: string[] = [];
  readonly messages: ReceivedSms[] = [];
  /** Сеть отклоняет отправку: +CMS ERROR. */
  rejectSubmit = false;
  /** Вставлять URC о входящем SMS перед OK. */
  injectUrc = false;
  connections = 0;
  private echo = true;
  private reference = 0;
  private readonly server: Server;
  private readonly sockets = new Set<Socket>();

  constructor() {
    this.server = createServer((socket) => this.accept(socket));
  }

  async listen(): Promise<number> {
    await new Promise<void>((resolve) => this.server.listen(0, '127.0.0.1', resolve));
    return (this.server.address() as AddressInfo).port;
  }

  /** Обрыв моста; после переподключения модем снова «с эхом», как после перезагрузки. */
  dropClients(): void {
    this.echo = true;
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
    let buffer = '';
    let pendingPhone: string | null = null;
    socket.on('data', (chunk: Buffer) => {
      buffer += chunk.toString('latin1');
      for (;;) {
        if (pendingPhone !== null) {
          const end = buffer.indexOf('\x1a');
          if (end < 0) return;
          this.messages.push({ phoneHex: pendingPhone, textHex: buffer.slice(0, end) });
          buffer = buffer.slice(end + 1);
          pendingPhone = null;
          this.reference++;
          socket.write(`\r\n+CMGS: ${this.reference}\r\n${this.injectUrc ? '\r\n+CMTI: "SM",3\r\n' : ''}\r\nOK\r\n`);
          continue;
        }
        const end = buffer.indexOf('\r');
        if (end < 0) return;
        const command = buffer.slice(0, end).trim();
        buffer = buffer.slice(end + 1);
        if (command === '') continue;
        this.commands.push(command);
        if (this.echo) socket.write(`${command}\r`);
        pendingPhone = this.respond(socket, command);
      }
    });
  }

  /** Возвращает номер получателя, если модем ждёт текст сообщения. */
  private respond(socket: Socket, command: string): string | null {
    if (command === 'ATE0') this.echo = false;
    const submit = /^AT\+CMGS="([0-9A-F]+)"$/.exec(command);
    if (submit) {
      if (this.rejectSubmit) {
        socket.write('\r\n+CMS ERROR: 500\r\n');
        return null;
      }
      socket.write('\r\n> ');
      return submit[1]!;
    }
    const known = ['AT', 'ATE0', 'AT+CMGF=1', 'AT+CSCS="UCS2"', 'AT+CSMP=17,167,0,8'];
    socket.write(known.includes(command) ? '\r\nOK\r\n' : '\r\nERROR\r\n');
    return null;
  }
}
