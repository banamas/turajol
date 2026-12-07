/**
 * Переписка кнопочного телефона с заводом. Источник правды — журнал SMS сервера; только что отправленное
 * и мгновенный ответ показываем сразу, пока журнал не перезапросился после отправки (иначе было бы
 * «пусто» на полсекунды, а потом сообщение «прыгнуло»).
 */
import type { SmsDTO } from '@tz/shared';

export interface PendingExchange {
  id: number;
  text: string;
  /** Ответ сервера на эту SMS (null — ответа нет или ещё не пришёл). */
  reply: string | null;
  /** Реальное время отправки (Date.now()). */
  sentAt: number;
}

export interface ThreadItem {
  key: string;
  /** mine — отправил водитель с телефона; plant — ответ завода. */
  from: 'mine' | 'plant';
  text: string;
  /** Время завода из журнала; null — ещё не в журнале. */
  at: number | null;
}

/**
 * messages — SMS этого номера из журнала (direction 'in' — пришли на завод, 'out' — ушли водителю);
 * journalUpdatedAt — реальное время последнего ответа журнала.
 */
export function buildThread(
  messages: readonly SmsDTO[],
  pending: readonly PendingExchange[],
  journalUpdatedAt: number,
): ThreadItem[] {
  const items: ThreadItem[] = [...messages]
    .sort((a, b) => a.at - b.at)
    .map((sms) => ({
      key: sms.id,
      from: sms.direction === 'in' ? 'mine' : 'plant',
      text: sms.text,
      at: sms.at,
    }));
  for (const exchange of pending) {
    if (exchange.sentAt < journalUpdatedAt) continue;
    items.push({ key: `pending-${exchange.id}`, from: 'mine', text: exchange.text, at: null });
    if (exchange.reply)
      items.push({ key: `pending-${exchange.id}-reply`, from: 'plant', text: exchange.reply, at: null });
  }
  return items;
}
