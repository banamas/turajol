/**
 * Симулятор SMS-шлюза для демо: ничего не отправляет, всё запоминает.
 * Канал зависит от интернета так же, как у настоящей связки «провайдер + GSM-модем»:
 * выключили интернет на демо-пульте — сообщения «уходят» через модем.
 */
import type { Clock } from '../../core/clock';
import type { Connectivity, SmsChannel, SmsGateway, SmsMessage, SmsSendResult } from '../types';
import { countSmsSegments } from './sms-text';

export interface SimSmsRecord extends SmsSendResult {
  phone: string;
  text: string;
  at: number;
}

export class SimSmsGateway implements SmsGateway {
  readonly kind = 'sim';
  private readonly records: SimSmsRecord[] = [];
  private counter = 0;

  constructor(
    private readonly connectivity: Connectivity,
    private readonly clock: Clock,
  ) {}

  channel(): SmsChannel {
    return this.connectivity.isOnline() ? 'provider' : 'gsm';
  }

  send(message: SmsMessage): Promise<SmsSendResult> {
    this.counter++;
    const result: SmsSendResult = {
      channel: this.channel(),
      providerId: `sim-${this.counter}`,
      parts: countSmsSegments(message.text).parts,
    };
    this.records.push({ ...result, phone: message.phone, text: message.text, at: this.clock.now() });
    return Promise.resolve(result);
  }

  /** Все «отправленные» сообщения по порядку. */
  sent(): readonly SimSmsRecord[] {
    return this.records;
  }

  stop(): void {
    // Симулятор не держит ресурсов.
  }
}
