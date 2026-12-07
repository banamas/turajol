/**
 * Защита входа: код из SMS сгорает после 5 ошибок и не перезапрашивается мгновенно, суточный
 * лимит кодов, код не попадает в журнал SMS, PIN персонала вне демо, пауза после неверных PIN
 * по (роль, адрес), а не на роль целиком.
 */
import { afterEach, describe, expect, it } from 'vitest';
import type { ServerEvent } from '@tz/shared';
import { DAY } from '@tz/shared';
import type { SmsMessage, SmsSendResult, SmsGateway } from '../../src/adapters/types';
import { AdapterError } from '../../src/adapters/errors';
import { AppError } from '../../src/core/errors';
import { hashPin } from '../../src/db/pin';
import { smsRepo, staffUsersRepo } from '../../src/db/repos';
import { AuthService } from '../../src/services/auth';
import { SMS_SECRET_MASK, SmsService } from '../../src/services/sms';
import { createHarness, flushPromises, smsTo, type Harness } from './harness';

let h: Harness;

afterEach(() => h.close());

function caught(fn: () => unknown): AppError {
  try {
    fn();
  } catch (err) {
    if (err instanceof AppError) return err;
    throw err;
  }
  throw new Error('expected AppError');
}

function wrongCode(code: string): string {
  return code === '0000' ? '1111' : '0000';
}

/** Сервис входа как вне демо: PIN обязателен (стенд по умолчанию — демо). */
function productionAuth(): AuthService {
  return new AuthService({ ...h.services.ctx, demo: false }, h.services.sms, h.services.notifications, 'prod-secret-0123456789abcdef');
}

describe('код из SMS', () => {
  it('после 5 ошибок код сгорает, а новый — только через интервал повтора', () => {
    h = createHarness();
    const auth = h.services.auth;
    const phone = '+77015550901';
    const { demoCode } = auth.requestCode(phone);
    for (let i = 0; i < 4; i++) {
      expect(() => auth.verifyCode({ phone, code: wrongCode(demoCode!) })).toThrowError(/Wrong code/);
    }
    expect(caught(() => auth.verifyCode({ phone, code: wrongCode(demoCode!) })).details).toEqual({ attemptsLeft: 0 });
    // Верный код после пятой ошибки уже не принимается.
    expect(caught(() => auth.verifyCode({ phone, code: demoCode! })).code).toBe('rate_limited');
    // Раньше строка удалялась — и новый код можно было запросить сразу (перебор за секунды).
    expect(caught(() => auth.requestCode(phone)).message).toMatch(/less than a minute/);
    h.real.advance(61_000);
    const next = auth.requestCode(phone);
    expect(auth.verifyCode({ phone, code: next.demoCode! }).driver.phone).toBe(phone);
  });

  it('не больше 10 кодов на номер за сутки (реальное время)', () => {
    h = createHarness();
    const auth = h.services.auth;
    const phone = '+77015550902';
    for (let i = 0; i < 10; i++) {
      auth.requestCode(phone);
      h.real.advance(61_000);
    }
    const limited = caught(() => auth.requestCode(phone));
    expect(limited.message).toMatch(/Too many codes/);
    expect((limited.details as { retryInSec: number }).retryInSec).toBeGreaterThan(20 * 3600);
    // Другой номер не страдает.
    expect(auth.requestCode('+77015550903').sent).toBe(true);
    h.real.advance(DAY);
    expect(auth.requestCode(phone).sent).toBe(true);
  });

  it('код уходит в шлюз, но в журнал SMS и SSE — только с маской', async () => {
    h = createHarness();
    const phone = '+77015550904';
    const published: string[] = [];
    h.bus.subscribeClient((e: ServerEvent) => {
      if (e.type === 'sms') published.push(e.data.text);
    });
    const { demoCode } = h.services.auth.requestCode(phone);
    await flushPromises();
    expect(smsTo(h, phone).some((t) => t.includes(demoCode!))).toBe(true);
    const logged = h.services.sms.list(phone);
    expect(logged).toHaveLength(1);
    expect(logged[0]?.text).toContain(SMS_SECRET_MASK);
    expect(logged[0]?.status).toBe('sent');
    expect(published.length).toBeGreaterThan(0);
    for (const text of [...published, ...logged.map((s) => s.text)]) expect(text).not.toContain(demoCode!);
  });
});

/** Шлюз, который падает с повторяемой ошибкой, пока его не «починят». */
class FlakyGateway implements SmsGateway {
  readonly kind = 'http';
  readonly sent: string[] = [];
  down = true;
  channel(): 'provider' {
    return 'provider';
  }
  send(message: SmsMessage): Promise<SmsSendResult> {
    if (this.down) return Promise.reject(new AdapterError('sms-http', 'network down', true));
    this.sent.push(message.text);
    return Promise.resolve({ channel: 'provider', providerId: `p${this.sent.length}`, parts: 1 });
  }
  stop(): void {
    // Ресурсов нет.
  }
}

describe('SMS с секретом при сбое сети', () => {
  it('повтор в том же процессе шлёт настоящий текст; после перезапуска маска не уходит, сообщение — failed', async () => {
    h = createHarness();
    const gateway = new FlakyGateway();
    const sms = new SmsService(h.services.ctx, gateway);
    const first = sms.send({ phone: '+77015550905', text: 'Код входа 4821', visitId: null, secret: '4821' });
    await flushPromises();
    expect(smsRepo.getById(h.db, first.id)).toMatchObject({ status: 'queued', text: `Код входа ${SMS_SECRET_MASK}` });
    gateway.down = false;
    sms.retryQueued();
    await flushPromises();
    expect(gateway.sent).toEqual(['Код входа 4821']);
    expect(smsRepo.getById(h.db, first.id)?.status).toBe('sent');

    gateway.down = true;
    const second = sms.send({ phone: '+77015550906', text: 'Код входа 7310', visitId: null, secret: '7310' });
    await flushPromises();
    gateway.down = false;
    // «Перезапуск»: новый сервис не знает настоящего текста.
    new SmsService(h.services.ctx, gateway).retryQueued();
    await flushPromises();
    expect(smsRepo.getById(h.db, second.id)?.status).toBe('failed');
    expect(gateway.sent.some((t) => t.includes(SMS_SECRET_MASK))).toBe(false);
  });
});

describe('PIN персонала вне демо', () => {
  it('STAFF_PIN_<РОЛЬ> задаёт PIN, остальные демо-PIN заменяются случайными и печатаются один раз', () => {
    h = createHarness();
    const auth = productionAuth();
    auth.provisionStaffPins({ STAFF_PIN_GATE: '246810' });
    expect(auth.staffLogin('gate', '246810').user.role).toBe('gate');
    expect(caught(() => auth.staffLogin('gate', '2222', '10.0.0.1')).code).toBe('unauthorized');
    expect(caught(() => auth.staffLogin('admin', '0000', '10.0.0.1')).code).toBe('unauthorized');

    const warnings = h.log.records.filter((r) => r.level === 'warn' && r.msg?.includes('STAFF_PIN_'));
    expect(warnings).toHaveLength(1);
    const dispatcherPin = /dispatcher \([^)]*\): (\d{6})/.exec(warnings[0]?.msg ?? '')?.[1];
    expect(dispatcherPin).toMatch(/^\d{6}$/);
    expect(warnings[0]?.msg).not.toContain('gate (');
    expect(auth.staffLogin('dispatcher', dispatcherPin).user.role).toBe('dispatcher');

    // Повторный старт: PIN уже не демо — ничего не меняем и не печатаем.
    const before = staffUsersRepo.getById(h.db, 'staff_dispatcher')?.pinHash;
    auth.provisionStaffPins({});
    expect(staffUsersRepo.getById(h.db, 'staff_dispatcher')?.pinHash).toBe(before);
    expect(h.log.records.filter((r) => r.msg?.includes('STAFF_PIN_'))).toHaveLength(1);
  });

  it('неверный STAFF_PIN_* останавливает старт; в демо PIN не трогаются', () => {
    h = createHarness();
    expect(() => productionAuth().provisionStaffPins({ STAFF_PIN_ADMIN: '12ab' })).toThrowError(/STAFF_PIN_ADMIN/);
    h.services.auth.provisionStaffPins({ STAFF_PIN_ADMIN: '9999' });
    expect(staffUsersRepo.getById(h.db, 'staff_admin')?.pinHash).toBe(hashPin('0000', 'staff_admin'));
  });

  it('пауза после неверных PIN — по (роль, адрес): весовщик на своём терминале не заблокирован', () => {
    h = createHarness();
    const auth = productionAuth();
    auth.provisionStaffPins({ STAFF_PIN_SCALE: '135790' });
    for (let i = 0; i < 4; i++) expect(caught(() => auth.staffLogin('scale', '000000', '10.0.0.66')).code).toBe('unauthorized');
    const locked = caught(() => auth.staffLogin('scale', '135790', '10.0.0.66'));
    expect(locked.code).toBe('rate_limited');
    expect(locked.details).toEqual({ retryInSec: 5 });
    expect(auth.staffLogin('scale', '135790', '10.0.0.7').user.role).toBe('scale');
    h.real.advance(5_000);
    expect(auth.staffLogin('scale', '135790', '10.0.0.66').user.role).toBe('scale');
  });
});
