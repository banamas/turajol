/**
 * Журнал и отправка SMS. Сообщение сначала записывается в журнал со статусом queued
 * (в той же транзакции, что и причина отправки), а уходит в шлюз только после коммита.
 * Ошибка сети не теряет сообщение: оно остаётся в очереди, задача повтора отправит его позже.
 *
 * Секреты (код входа) в журнал не попадают: журнал видят диспетчер, КПП и весовая, и он
 * уходит по SSE. В БД и на экранах — текст с маской, настоящий текст — только в памяти до отправки.
 */
import type { SmsDTO } from '@tz/shared';
import { isRetryableAdapterError, type SmsGateway } from '../adapters';
import { describeError } from '../adapters/errors';
import { toSmsDTO } from '../db/mappers';
import { driversRepo, smsRepo } from '../db/repos';
import { DEMO_DRIVER_PHONE } from '../db/seed/fleet';
import type { SmsRow } from '../db/types';
import type { ServiceContext } from './context';

export interface OutgoingSms {
  phone: string;
  text: string;
  visitId: string | null;
  /** Фрагмент текста, который нельзя хранить и показывать (код входа): в журнале он заменяется маской. */
  secret?: string;
}

/** Чем закрыт секрет в журнале SMS. */
export const SMS_SECRET_MASK = '••••';

/** После стольких неудачных попыток сообщение помечается failed и больше не повторяется. */
const MAX_ATTEMPTS = 5;

export class SmsService {
  /** Сообщения, которые прямо сейчас у шлюза, — чтобы задача повтора не отправила их дважды. */
  private readonly inFlight = new Set<string>();
  /** Настоящий текст сообщений с секретом (id → текст), пока они не отправлены или не брошены. */
  private readonly secretTexts = new Map<string, string>();

  constructor(
    private readonly ctx: ServiceContext,
    private readonly gateway: SmsGateway,
    /**
     * Шлюз для водителей модели завода (демо с настоящим провайдером): их номера вымышленные и могут
     * принадлежать реальным людям, поэтому их SMS остаются внутри системы. null — все SMS через gateway.
     */
    private readonly modelGateway: SmsGateway | null = null,
  ) {}

  send(message: OutgoingSms): SmsDTO {
    const secret = message.secret ?? '';
    const row = this.ctx.uow.run(() =>
      smsRepo.insert(this.ctx.db, {
        at: this.ctx.clock.now(),
        direction: 'out',
        phone: message.phone,
        text: secret === '' ? message.text : message.text.replaceAll(secret, SMS_SECRET_MASK),
        channel: this.gateway.channel(),
        status: 'queued',
        visitId: message.visitId,
        attempts: 0,
      }),
    );
    if (secret !== '') this.secretTexts.set(row.id, message.text);
    this.ctx.uow.afterCommit(() => {
      this.publish(row);
      this.dispatch(row);
    });
    return toSmsDTO(row);
  }

  logInbound(phone: string, text: string, visitId: string | null): SmsDTO {
    const row = this.ctx.uow.run(() =>
      smsRepo.insert(this.ctx.db, {
        at: this.ctx.clock.now(),
        direction: 'in',
        phone,
        text,
        channel: this.gateway.channel(),
        status: 'received',
        visitId,
        attempts: 0,
      }),
    );
    this.ctx.uow.afterCommit(() => this.publish(row));
    return toSmsDTO(row);
  }

  list(phone?: string): SmsDTO[] {
    return smsRepo.list(this.ctx.db, { phone, limit: 200 }).map(toSmsDTO);
  }

  channel(): SmsDTO['channel'] {
    return this.gateway.channel();
  }

  counts(): { queued: number; sent: number } {
    return {
      queued: smsRepo.countByStatus(this.ctx.db, 'queued'),
      sent: smsRepo.countByStatus(this.ctx.db, 'sent') + smsRepo.countByStatus(this.ctx.db, 'delivered'),
    };
  }

  /** Задача повтора: отправить всё, что застряло в очереди (сбой сети, перезапуск сервера). */
  retryQueued(): void {
    this.forgetDeletedSecrets();
    for (const row of smsRepo.listByStatus(this.ctx.db, 'queued', 50)) {
      if (row.direction === 'out') this.dispatch(row);
    }
  }

  private dispatch(row: SmsRow): void {
    if (this.inFlight.has(row.id)) return;
    const text = this.gatewayText(row);
    if (text === null) {
      // Настоящий текст потерян (перезапуск сервера): маску водителю не шлём — он запросит новый код.
      this.finish(row.id, { status: 'failed' });
      return;
    }
    this.inFlight.add(row.id);
    this.gatewayFor(row.phone)
      .send({ phone: row.phone, text })
      .then((result) => this.finish(row.id, { status: 'sent', channel: result.channel }))
      .catch((err: unknown) => {
        const attempts = row.attempts + 1;
        const giveUp = !isRetryableAdapterError(err) || attempts >= MAX_ATTEMPTS;
        this.ctx.log.warn({ err: describeError(err), smsId: row.id, attempts, giveUp }, 'sms send failed');
        this.finish(row.id, { status: giveUp ? 'failed' : 'queued', attempts });
      });
  }

  /** Дойдёт ли SMS на этот номер по-настоящему (а не останется в симуляторе шлюза). */
  deliversForReal(phone: string): boolean {
    return this.gatewayFor(phone).kind !== 'sim';
  }

  /** Водители модели завода и демо-водитель с вымышленным номером — во внутренний шлюз, остальные — в настоящий. */
  private gatewayFor(phone: string): SmsGateway {
    if (this.modelGateway === null) return this.gateway;
    if (phone === DEMO_DRIVER_PHONE) return this.modelGateway;
    return driversRepo.getByPhone(this.ctx.db, phone)?.simulated === true ? this.modelGateway : this.gateway;
  }

  /** Текст для шлюза; null — сообщение с секретом, чей настоящий текст уже не восстановить. */
  private gatewayText(row: SmsRow): string | null {
    const secretText = this.secretTexts.get(row.id);
    if (secretText !== undefined) return secretText;
    return row.text.includes(SMS_SECRET_MASK) ? null : row.text;
  }

  /** Сброс демо удаляет журнал SMS: секреты удалённых сообщений больше не нужны. */
  private forgetDeletedSecrets(): void {
    for (const id of [...this.secretTexts.keys()]) {
      if (!this.inFlight.has(id) && !smsRepo.getById(this.ctx.db, id)) this.secretTexts.delete(id);
    }
  }

  private finish(id: string, patch: Parameters<typeof smsRepo.update>[2]): void {
    this.inFlight.delete(id);
    if (patch.status !== 'queued') this.secretTexts.delete(id);
    try {
      const current = smsRepo.getById(this.ctx.db, id);
      // Сброс демо мог удалить строку, пока сообщение было у шлюза.
      if (!current) return;
      const updated = smsRepo.update(this.ctx.db, id, {
        ...patch,
        attempts: patch.attempts ?? current.attempts + 1,
      });
      this.publish(updated);
    } catch (err) {
      this.ctx.log.error({ err, smsId: id }, 'sms status update failed');
    }
  }

  private publish(row: SmsRow): void {
    this.ctx.bus.publish('sms', toSmsDTO(row));
  }
}
