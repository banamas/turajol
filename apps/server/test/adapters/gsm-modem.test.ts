import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { AtCommandError } from '../../src/adapters/sms/at-channel';
import { GSM_INIT_COMMANDS, GsmModemSmsGateway } from '../../src/adapters/sms/gsm-modem-sms';
import { encodeUcs2Hex } from '../../src/adapters/sms/sms-text';
import { FakeGsmModem } from './fake-gsm-modem';
import { createTestLogger, decodeUcs2Hex, waitFor } from './helpers';

describe('GsmModemSmsGateway против поддельного модема', () => {
  let modem: FakeGsmModem;
  let gateway: GsmModemSmsGateway;

  beforeEach(async () => {
    modem = new FakeGsmModem();
    const port = await modem.listen();
    gateway = new GsmModemSmsGateway({
      host: '127.0.0.1',
      port,
      log: createTestLogger(),
      commandTimeoutMs: 1_000,
      submitTimeoutMs: 1_000,
      backoff: { initialMs: 30, maxMs: 100, jitter: 0 },
    });
    gateway.start();
  });

  afterEach(async () => {
    gateway.stop();
    await modem.close();
  });

  it('настраивает модем и отправляет SMS в UCS-2 (номер тоже в UCS-2)', async () => {
    const text = 'Сәлеметсіз бе! Проезжайте к КПП №1';
    const result = await gateway.send({ phone: '+77011234567', text });

    const submit = `AT+CMGS="${encodeUcs2Hex('+77011234567')}"`;
    expect(modem.commands).toEqual([...GSM_INIT_COMMANDS, submit]);
    expect(modem.commands).toContain('AT+CSMP=17,167,0,8');
    expect(modem.messages).toHaveLength(1);
    expect(decodeUcs2Hex(modem.messages[0]!.phoneHex)).toBe('+77011234567');
    expect(decodeUcs2Hex(modem.messages[0]!.textHex)).toBe(text);
    expect(result).toEqual({ channel: 'gsm', providerId: '1', parts: 1 });
  });

  it('второе сообщение — без повторной настройки; URC посреди ответа не мешает', async () => {
    modem.injectUrc = true;
    await gateway.send({ phone: '+77011234567', text: 'Раз' });
    await gateway.send({ phone: '+77019876543', text: 'Два' });
    expect(modem.commands.filter((c) => c === 'AT+CMGF=1')).toHaveLength(1);
    expect(modem.messages.map((m) => decodeUcs2Hex(m.textHex))).toEqual(['Раз', 'Два']);
  });

  it('длинный текст уходит пронумерованными частями', async () => {
    const text = 'Слот перенесён на 15:00. Приоритет сохранён — вы предупредили заранее. Ждём вас на буферной стоянке.';
    const result = await gateway.send({ phone: '+77011234567', text });
    const parts = modem.messages.map((m) => decodeUcs2Hex(m.textHex));
    expect(result.parts).toBe(parts.length);
    expect(parts.length).toBeGreaterThan(1);
    expect(parts.every((p, i) => p.startsWith(`(${i + 1}/${parts.length}) `) && p.length <= 70)).toBe(true);
    expect(result.providerId).toBe(parts.map((_, i) => String(i + 1)).join(','));
  });

  it('ошибка сети модема — AtCommandError с признаком повтора', async () => {
    modem.rejectSubmit = true;
    const error = await gateway.send({ phone: '+77011234567', text: 'x' }).catch((err: unknown) => err);
    expect(error).toBeInstanceOf(AtCommandError);
    expect(error).toMatchObject({ retryable: true, response: '+CMS ERROR: 500' });
  });

  it('после обрыва моста переподключается и настраивает модем заново', async () => {
    await gateway.send({ phone: '+77011234567', text: 'Раз' });
    modem.dropClients();
    await waitFor(() => modem.connections === 2);
    await gateway.send({ phone: '+77011234567', text: 'Два' });
    expect(modem.commands.filter((c) => c === 'AT+CSCS="UCS2"')).toHaveLength(2);
    expect(modem.messages).toHaveLength(2);
  });

  it('отвергает номер не в формате E.164 без обращения к модему', async () => {
    await expect(gateway.send({ phone: '87011234567', text: 'x' })).rejects.toMatchObject({ retryable: false });
    expect(modem.commands).toHaveLength(0);
  });
});
