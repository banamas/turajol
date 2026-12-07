/**
 * Облачный провайдер, а при его недоступности — GSM-модем на заводе.
 *  - Интернета нет → сразу модем (провайдер всё равно недоступен).
 *  - Провайдер отказал (сеть, баланс, ключ) → модем: водитель должен получить вызов на КПП
 *    при любой поломке облака.
 *  - Модема нет → ошибка провайдера уходит вызывающему (сервис уведомлений повторит позже).
 */
import { AdapterError } from '../errors';
import type { AdapterLogger, Connectivity, SmsChannel, SmsGateway, SmsMessage, SmsSendResult } from '../types';

export class FailoverSmsGateway implements SmsGateway {
  readonly kind = 'failover';

  constructor(
    private readonly primary: SmsGateway,
    private readonly fallback: SmsGateway | null,
    private readonly connectivity: Connectivity,
    private readonly log: AdapterLogger,
  ) {}

  channel(): SmsChannel {
    return !this.connectivity.isOnline() && this.fallback ? this.fallback.channel() : this.primary.channel();
  }

  async send(message: SmsMessage): Promise<SmsSendResult> {
    if (!this.connectivity.isOnline()) {
      if (this.fallback) return this.fallback.send(message);
      throw new AdapterError('sms', 'No internet and no GSM modem configured', true);
    }
    try {
      return await this.primary.send(message);
    } catch (err) {
      if (!this.fallback) throw err;
      this.log.warn({ err }, 'SMS provider failed, sending via GSM modem');
      return this.fallback.send(message);
    }
  }

  stop(): void {
    this.primary.stop();
    this.fallback?.stop();
  }
}
