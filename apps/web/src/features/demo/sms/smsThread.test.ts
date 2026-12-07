import type { SmsDTO } from '@tz/shared';
import { describe, expect, it } from 'vitest';
import { buildThread } from './smsThread';

const sms = (id: string, direction: 'in' | 'out', text: string, at: number): SmsDTO => ({
  id,
  at,
  direction,
  phone: '+77000000001',
  text,
  channel: 'sim',
  status: direction === 'in' ? 'received' : 'delivered',
  visitId: null,
});

describe('buildThread', () => {
  it('сортирует журнал по времени и различает стороны', () => {
    const thread = buildThread([sms('b', 'out', 'Окно 10:00', 2), sms('a', 'in', '2 30', 1)], [], 0);
    expect(thread.map((item) => [item.from, item.text])).toEqual([
      ['mine', '2 30'],
      ['plant', 'Окно 10:00'],
    ]);
  });

  it('показывает отправленное и ответ, пока журнал не обновился', () => {
    const pending = [{ id: 1, text: '1', reply: 'Принято', sentAt: 1_000 }];
    expect(buildThread([], pending, 500).map((item) => item.text)).toEqual(['1', 'Принято']);
    expect(buildThread([], pending, 1_500)).toEqual([]);
  });
});
