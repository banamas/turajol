/**
 * Режим показа (SHOWCASE): модель завода работает, но вход как в настоящей системе — код из SMS
 * не возвращается в ответе, персонал входит по PIN; настоящий SMS-шлюз получает только SMS живых
 * водителей, а вымышленные номера модели завода остаются внутри системы.
 */
import { afterEach, describe, expect, it } from 'vitest';
import type { SmsMessage, SmsSendResult, SmsGateway } from '../../src/adapters/types';
import { SimSmsGateway } from '../../src/adapters';
import { AppError } from '../../src/core/errors';
import { driversRepo } from '../../src/db/repos';
import { DEMO_DRIVER_PHONE } from '../../src/db/seed/fleet';
import { AuthService } from '../../src/services/auth';
import { demoShortcuts, staffPinRequired } from '../../src/services/context';
import { demoDayStart } from '../../src/services/demo';
import { SmsService } from '../../src/services/sms';
import { createHarness, flushPromises, type Harness } from './harness';

let h: Harness | undefined;

afterEach(() => {
  h?.close();
  h = undefined;
});

/** «Настоящий провайдер»: запоминает, кому ушли SMS. */
class RecordingGateway implements SmsGateway {
  readonly kind = 'http';
  readonly phones: string[] = [];
  channel(): 'provider' {
    return 'provider';
  }
  send(message: SmsMessage): Promise<SmsSendResult> {
    this.phones.push(message.phone);
    return Promise.resolve({ channel: 'provider', providerId: `p${this.phones.length}`, parts: 1 });
  }
  stop(): void {
    // Ресурсов нет.
  }
}

function showcaseCtx(harness: Harness) {
  return { ...harness.services.ctx, demo: true, showcase: true };
}

describe('режим показа', () => {
  it('упрощения демо выключены только в режиме показа', () => {
    expect(demoShortcuts({ demo: true })).toBe(true);
    expect(demoShortcuts({ demo: true, showcase: true })).toBe(false);
    expect(demoShortcuts({ demo: false })).toBe(false);
  });

  it('с SMS-провайдером код не возвращается в ответе, персоналу нужен PIN', () => {
    const harness = (h = createHarness());
    const ctx = showcaseCtx(harness);
    const sms = new SmsService(ctx, new RecordingGateway());
    const auth = new AuthService(ctx, sms, harness.services.notifications, 'showcase-secret-0123456789abc');
    expect(auth.requestCode('+77015550931').demoCode).toBeNull();
    auth.provisionStaffPins({ STAFF_PIN_DISPATCHER: '482913' });
    expect(() => auth.staffLogin('dispatcher', undefined, '10.0.0.5')).toThrowError(AppError);
    expect(auth.staffLogin('dispatcher', '482913').user.role).toBe('dispatcher');
  });

  it('STAFF_PIN=false: персонал входит без PIN, код из SMS по-прежнему не в ответе', () => {
    const harness = (h = createHarness());
    const ctx = { ...showcaseCtx(harness), staffPin: false };
    expect(staffPinRequired(ctx)).toBe(false);
    expect(staffPinRequired(showcaseCtx(harness))).toBe(true);
    const sms = new SmsService(ctx, new RecordingGateway());
    const auth = new AuthService(ctx, sms, harness.services.notifications, 'showcase-secret-0123456789abc');
    auth.provisionStaffPins({ STAFF_PIN_DISPATCHER: '482913' });
    expect(auth.staffLogin('dispatcher', undefined, '10.0.0.5').user.role).toBe('dispatcher');
    // Пульт модели завода — по-прежнему только по PIN.
    expect(staffPinRequired(ctx, 'admin')).toBe(true);
    expect(() => auth.staffLogin('admin', undefined, '10.0.0.6')).toThrowError(AppError);
    expect(auth.requestCode('+77015550934').demoCode).toBeNull();
  });

  it('без SMS-провайдера код показывается на экране — иначе зарегистрироваться невозможно', () => {
    const harness = (h = createHarness());
    const auth = new AuthService(showcaseCtx(harness), harness.services.sms, harness.services.notifications, 'showcase-secret-0123456789abc');
    expect(auth.requestCode('+77015550933').demoCode).toMatch(/^\d{4}$/);
  });

  it('настоящий шлюз получает SMS живых водителей, но не водителей модели завода', async () => {
    const harness = (h = createHarness());
    const real = new RecordingGateway();
    const model = new SimSmsGateway({ isOnline: () => true } as never, harness.clock);
    const sms = new SmsService(harness.services.ctx, real, model);
    const simulated = driversRepo.list(harness.db, { simulated: true })[0];
    expect(simulated).toBeDefined();

    sms.send({ phone: simulated!.phone, text: 'Вызов на КПП', visitId: null });
    sms.send({ phone: DEMO_DRIVER_PHONE, text: 'Статус', visitId: null });
    sms.send({ phone: '+77015550932', text: 'Код входа 1234', visitId: null, secret: '1234' });
    await flushPromises();

    expect(real.phones).toEqual(['+77015550932']);
    expect(model.sent().map((m) => m.phone)).toEqual([simulated!.phone, DEMO_DRIVER_PHONE]);
    expect(sms.list().every((m) => m.status === 'sent')).toBe(true);
  });

  it('день показа начинается с текущего момента, обычное демо — с 07:40', () => {
    const now = Date.UTC(2026, 11, 6, 9, 15);
    expect(demoDayStart(now, 'now', 300)).toBe(now);
    expect(demoDayStart(now, '07:40', 300)).toBe(Date.UTC(2026, 11, 6, 2, 40));
  });
});
