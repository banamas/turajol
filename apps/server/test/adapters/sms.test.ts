import { describe, expect, it } from 'vitest';
import { FixedClock } from '../../src/core/clock';
import { ConnectivityMonitor } from '../../src/adapters/connectivity';
import { AdapterError } from '../../src/adapters/errors';
import { FailoverSmsGateway } from '../../src/adapters/sms/failover-sms';
import { HttpSmsGateway, interpretProviderResponse } from '../../src/adapters/sms/http-sms';
import { SimSmsGateway } from '../../src/adapters/sms/sim-sms';
import { countSmsSegments, encodeUcs2Hex, splitSmsText } from '../../src/adapters/sms/sms-text';
import type { SmsGateway, SmsMessage, SmsSendResult } from '../../src/adapters/types';
import type { FetchFn } from '../../src/adapters/util/http';
import { createTestLogger, decodeUcs2Hex, jsonResponse } from './helpers';

const MESSAGE: SmsMessage = { phone: '+77011234567', text: 'Проезжайте к КПП №1' };

describe('текст SMS', () => {
  it('считает части: кириллица — UCS-2 (70/67), латиница — GSM-7 (160/153)', () => {
    expect(countSmsSegments('Vy vyzvany na KPP 1')).toEqual({ encoding: 'gsm7', parts: 1 });
    expect(countSmsSegments('x'.repeat(161))).toEqual({ encoding: 'gsm7', parts: 2 });
    expect(countSmsSegments('{'.repeat(81))).toEqual({ encoding: 'gsm7', parts: 2 }); // расширение = 2 септета
    expect(countSmsSegments('Ә'.repeat(70))).toEqual({ encoding: 'ucs2', parts: 1 });
    expect(countSmsSegments('Ә'.repeat(71))).toEqual({ encoding: 'ucs2', parts: 2 });
  });

  it('UCS-2 hex обратим, включая казахские буквы', () => {
    const text = 'Сәлем, Қайрат! ұ ү і ң ғ һ';
    expect(decodeUcs2Hex(encodeUcs2Hex(text))).toBe(text);
    expect(encodeUcs2Hex('+7')).toBe('002B0037');
  });

  it('режет длинный текст по словам и нумерует части, каждая ≤ 70', () => {
    const text =
      'Ваш слот перенесён на 15:00: по пробкам вы будете около 14:40. Приоритет сохранён — вы предупредили заранее. Диспетчер: +7 701 000 00 00';
    const parts = splitSmsText(text);
    expect(parts.length).toBeGreaterThan(1);
    expect(parts.every((p) => p.length <= 70)).toBe(true);
    expect(parts[0]!.startsWith(`(1/${parts.length}) `)).toBe(true);
    const restored = parts.map((p) => p.replace(/^\(\d+\/\d+\) /, '')).join(' ');
    expect(restored).toBe(text);
    expect(splitSmsText('Короткое')).toEqual(['Короткое']);
  });
});

describe('SimSmsGateway', () => {
  it('канал «провайдер» при интернете и «GSM» без него', async () => {
    const connectivity = new ConnectivityMonitor(createTestLogger());
    const sms = new SimSmsGateway(connectivity, new FixedClock(500));
    await expect(sms.send(MESSAGE)).resolves.toMatchObject({ channel: 'provider', parts: 1 });
    connectivity.setOnline(false);
    expect(sms.channel()).toBe('gsm');
    await expect(sms.send(MESSAGE)).resolves.toMatchObject({ channel: 'gsm' });
    expect(sms.sent().map((r) => [r.channel, r.phone, r.at])).toEqual([
      ['provider', '+77011234567', 500],
      ['gsm', '+77011234567', 500],
    ]);
  });
});

class RecordingGateway implements SmsGateway {
  readonly kind = 'gsm';
  readonly sent: SmsMessage[] = [];
  constructor(private readonly failWith: Error | null = null) {}
  channel() {
    return 'gsm' as const;
  }
  async send(message: SmsMessage): Promise<SmsSendResult> {
    if (this.failWith) throw this.failWith;
    this.sent.push(message);
    return { channel: 'gsm', providerId: '1', parts: 1 };
  }
  stop(): void {}
}

describe('FailoverSmsGateway', () => {
  it('без интернета сразу идёт через модем', async () => {
    const connectivity = new ConnectivityMonitor(createTestLogger());
    const provider = new RecordingGateway();
    const modem = new RecordingGateway();
    const sms = new FailoverSmsGateway(provider, modem, connectivity, createTestLogger());
    connectivity.setOnline(false);
    expect(sms.channel()).toBe('gsm');
    await sms.send(MESSAGE);
    expect([provider.sent.length, modem.sent.length]).toEqual([0, 1]);
  });

  it('отказ провайдера → модем; без модема ошибка уходит вызывающему', async () => {
    const connectivity = new ConnectivityMonitor(createTestLogger());
    const failing = new RecordingGateway(new AdapterError('sms:http', 'balance', false));
    const modem = new RecordingGateway();
    await new FailoverSmsGateway(failing, modem, connectivity, createTestLogger()).send(MESSAGE);
    expect(modem.sent).toHaveLength(1);
    await expect(new FailoverSmsGateway(failing, null, connectivity, createTestLogger()).send(MESSAGE)).rejects.toThrow(
      'balance',
    );
    connectivity.setOnline(false);
    await expect(
      new FailoverSmsGateway(new RecordingGateway(), null, connectivity, createTestLogger()).send(MESSAGE),
    ).rejects.toMatchObject({ retryable: true });
  });
});

describe('HttpSmsGateway', () => {
  const template = 'https://api.example.kz/send?recipient={phone}&text={text}&apiKey={apiKey}&from={sender}';

  it('подставляет параметры в шаблон и возвращает id провайдера', async () => {
    const urls: string[] = [];
    const fetchFn: FetchFn = async (input) => {
      urls.push(String(input));
      return jsonResponse({ code: 0, data: { campaignId: '9', messageId: '4455' }, message: '' });
    };
    const sms = new HttpSmsGateway({ urlTemplate: template, apiKey: 'k&y', sender: 'TuraZhol', log: createTestLogger(), fetchFn });
    await expect(sms.send(MESSAGE)).resolves.toEqual({ channel: 'provider', providerId: '4455', parts: 1 });
    const url = new URL(urls[0]!);
    expect(url.searchParams.get('recipient')).toBe('77011234567');
    expect(url.searchParams.get('text')).toBe(MESSAGE.text);
    expect(url.searchParams.get('apiKey')).toBe('k&y');
  });

  it('повторяет временные ошибки с паузой и сдаётся на постоянных', async () => {
    const statuses = [503, 429, 200];
    const pauses: number[] = [];
    const fetchFn: FetchFn = async () => new Response('{"id": 77}', { status: statuses.shift() ?? 500 });
    const sms = new HttpSmsGateway({
      urlTemplate: template,
      apiKey: 'k',
      sender: 's',
      log: createTestLogger(),
      fetchFn,
      sleepFn: async (ms) => {
        pauses.push(ms);
      },
    });
    await expect(sms.send(MESSAGE)).resolves.toMatchObject({ providerId: '77' });
    expect(pauses).toEqual([1_000, 2_000]);

    const rejecting = new HttpSmsGateway({
      urlTemplate: template,
      apiKey: 'k',
      sender: 's',
      log: createTestLogger(),
      fetchFn: async () => jsonResponse({ code: 1, message: 'Неверный номер' }),
      sleepFn: async () => {},
    });
    await expect(rejecting.send(MESSAGE)).rejects.toMatchObject({ retryable: false });
  });

  it('требует {phone} и {text} в шаблоне', () => {
    expect(() => new HttpSmsGateway({ urlTemplate: 'https://x/send', apiKey: '', sender: '', log: createTestLogger() })).toThrow(
      /\{phone\} and \{text\}/,
    );
  });

  it('разбирает ответы разных провайдеров', () => {
    expect(interpretProviderResponse(200, 'OK')).toEqual({ ok: true, providerId: null });
    expect(interpretProviderResponse(200, '{"id":123,"cnt":1}')).toEqual({ ok: true, providerId: '123' });
    expect(interpretProviderResponse(200, '{"error":"no money","error_code":3}')).toMatchObject({ ok: false, retryable: false });
    expect(interpretProviderResponse(401, '')).toMatchObject({ ok: false, retryable: false });
    expect(interpretProviderResponse(502, '')).toMatchObject({ ok: false, retryable: true });
  });
});

describe('ConnectivityMonitor', () => {
  it('онлайн = ручной флаг И проверка; уведомляет только о реальных изменениях', async () => {
    const connectivity = new ConnectivityMonitor(createTestLogger());
    const changes: boolean[] = [];
    connectivity.onChange((online) => changes.push(online));
    connectivity.setOnline(true);
    connectivity.setOnline(false);
    connectivity.setOnline(true);

    let reachable = false;
    connectivity.startProbe(async () => reachable, 10);
    await new Promise((resolve) => setTimeout(resolve, 30));
    expect(connectivity.isOnline()).toBe(false);
    reachable = true;
    await new Promise((resolve) => setTimeout(resolve, 40));
    expect(connectivity.isOnline()).toBe(true);
    connectivity.stop();
    expect(changes).toEqual([false, true, false, true]);
  });
});
