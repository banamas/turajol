/** Чистые части сервисного слоя: очередь на въезд, единица работы, токены, тексты SMS. */
import { describe, expect, it } from 'vitest';
import { LANGS, MINUTE, NOTIFICATION_KINDS, type NotificationKind } from '@tz/shared';
import { openMigratedDatabase } from '../../src/db/client';
import { kvRepo } from '../../src/db/repos';
import { DEFAULT_PARAMS } from '../../src/domain/params';
import { UnitOfWork } from '../../src/services/context';
import type { NotificationParamsMap } from '../../src/services/notification-params';
import { createTextFormat, renderNotificationSms, renderReply } from '../../src/services/notification-texts';
import { queueOrder, type QueueVisit } from '../../src/services/queue';
import { issueToken, readToken } from '../../src/services/tokens';

const NOW = Date.UTC(2026, 10, 29, 4, 0); // 09:00 по заводу

function waiting(id: string, patch: Partial<QueueVisit>): QueueVisit {
  return {
    id,
    status: 'arrived',
    slotStart: NOW,
    standby: false,
    arrivedAt: NOW - 10 * MINUTE,
    calledAt: null,
    materialId: 'clay',
    earlyReport: false,
    delayReportedMin: null,
    priorityReasons: [],
    ...patch,
  };
}

describe('очередь на въезд', () => {
  it('вызванные → ждущие 2 ч → в своём окне → режим ожидания по π → раньше окна', () => {
    const rules = { now: NOW, callAheadMin: 15, urgency: () => 0, fairness: DEFAULT_PARAMS.fairness };
    const order = queueOrder(
      [
        waiting('standby', { standby: true, slotStart: null }),
        waiting('early', { slotStart: NOW + 60 * MINUTE }),
        waiting('window', {}),
        waiting('aged', { slotStart: NOW + 90 * MINUTE, arrivedAt: NOW - 130 * MINUTE }),
        waiting('called', { status: 'called', calledAt: NOW - MINUTE }),
        waiting('gone', { status: 'at_gate' }),
      ],
      rules,
    );
    // Раньше своего окна — после ожидающих: ИИ вызовет их только к окну (как callNext).
    expect(order).toEqual(['called', 'aged', 'window', 'standby', 'early']);
  });

  it('в режиме ожидания честно предупредивший впереди молча опоздавшего (F2)', () => {
    const rules = { now: NOW, callAheadMin: 15, urgency: () => 0, fairness: DEFAULT_PARAMS.fairness };
    const order = queueOrder(
      [
        waiting('silent', { standby: true, slotStart: null, arrivedAt: NOW - 30 * MINUTE }),
        waiting('honest', { standby: true, slotStart: null, earlyReport: true, arrivedAt: NOW - 5 * MINUTE }),
      ],
      rules,
    );
    expect(order).toEqual(['honest', 'silent']);
  });
});

describe('единица работы', () => {
  it('эффекты — только после коммита; откат вложенной части отменяет её эффекты', () => {
    const { db } = openMigratedDatabase();
    const log = { debug() {}, info() {}, warn() {}, error() {} };
    const uow = new UnitOfWork(db, log);
    const effects: string[] = [];
    uow.run(() => {
      kvRepo.set(db, 'a', 1);
      uow.afterCommit(() => effects.push('a'));
      uow.afterCommit(() => effects.push('dedup'), 'k');
      uow.afterCommit(() => effects.push('dedup-again'), 'k');
      try {
        uow.run(() => {
          kvRepo.set(db, 'b', 2);
          uow.afterCommit(() => effects.push('b'));
          throw new Error('rollback');
        });
      } catch {
        // вложенная часть откатилась
      }
      expect(effects).toEqual([]);
    });
    expect(effects).toEqual(['a', 'dedup']);
    expect(kvRepo.get(db, 'b')).toBeNull();
    expect(() => uow.run(() => {
      uow.afterCommit(() => effects.push('never'));
      throw new Error('outer');
    })).toThrow('outer');
    expect(effects).not.toContain('never');
  });
});

describe('токены', () => {
  it('подпись, срок и подмена', () => {
    const token = issueToken({ sub: 'drv_1', role: 'driver', exp: 2_000 }, 'secret');
    expect(readToken(token, 'secret', 1_000)).toEqual({ sub: 'drv_1', role: 'driver', exp: 2_000 });
    expect(readToken(token, 'secret', 2_000)).toBeNull();
    expect(readToken(token, 'other', 1_000)).toBeNull();
    const [body, sig] = token.split('.');
    const forged = Buffer.from(JSON.stringify({ sub: 'drv_1', role: 'admin', exp: 2_000 })).toString('base64url');
    expect(readToken(`${forged}.${sig}`, 'secret', 1_000)).toBeNull();
    expect(readToken(`${body}`, 'secret', 1_000)).toBeNull();
  });
});

describe('тексты SMS', () => {
  const samples: { [K in NotificationKind]: NotificationParamsMap[K] } = {
    booked: { number: 'ТЖ-0142', slotStart: NOW, slotEnd: NOW + 30 * MINUTE, passCode: 'TZ-7KQ4-M9XP' },
    reminder: { slotStart: NOW, slotEnd: NOW + 30 * MINUTE, minutesLeft: 30 },
    confirm_request: { slotStart: NOW, slotEnd: NOW + 30 * MINUTE },
    leave_now: { slotStart: NOW, leaveAt: NOW - 40 * MINUTE },
    moved_later: { decisionId: 'a', fromSlotStart: NOW, toSlotStart: NOW + 90 * MINUTE, reason: 'early_report', etaAt: null, pLate: 0.9, earlyReport: true },
    offer_earlier: { decisionId: 'a', fromSlotStart: NOW, toSlotStart: NOW - 30 * MINUTE, expiresAt: NOW + 5 * MINUTE },
    offer_expired: { decisionId: 'a', toSlotStart: NOW },
    called: { gateId: 'gate1', expiresAt: NOW + 15 * MINUTE, reason: 'gate_free' },
    call_reminder: { calledAt: NOW, expired: true },
    call_cancelled: {},
    gate_passed: { plate: '347 KTX 02', gateId: 'gate1', weighbridgeId: 'wb1' },
    weighed: {
      step: 'second', kg: 13_500, scaleId: 'wb1', at: NOW, grossKg: 36_000, tareKg: 13_500, netKg: 22_500,
      declaredKg: 22_600, diffKg: 100, diffPct: 0.44, verdict: 'ok', overloadKg: 0, manual: false,
    },
    completed: { minutesOnSite: 47, baselineMin: 95, netKg: 22_500 },
    cancelled: { early: true, byDriver: true },
    no_show: { slotStart: NOW },
    breakdown_ack: { priorityUntil: NOW + 24 * 60 * MINUTE },
    delay_ack: { minutes: 15, slotStart: NOW, slotKept: true, pending: false },
    hold: { reason: 'weight_discrepancy' },
    stop_check: { stoppedMin: 25 },
    reweigh_scheduled: { weighbridgeId: 'wb2' },
    platform_beam: { scaleId: 'wb1', beam: 'entry', move: 'forward' },
    scale_changed: { weighbridgeId: 'wb2', previousId: 'wb1', reason: 'offline' },
  };
  const names = {
    gate1: { ru: 'КПП №1', kk: '№1 өткізу пункті', en: 'Gate 1' },
    // Как в справочнике точек (db/seed/world.ts).
    wb1: { ru: 'Весовая №1', kk: '№1 таразы', en: 'Weighbridge 1' },
    wb2: { ru: 'Весовая №2', kk: '№2 таразы', en: 'Weighbridge 2' },
  };

  it('каждый вид на трёх языках: время по заводу, без «undefined», разумная длина', () => {
    for (const lang of LANGS) {
      const f = createTextFormat(lang, 300, NOW, (id) => names[id as keyof typeof names] ?? null);
      for (const kind of NOTIFICATION_KINDS) {
        const text = renderNotificationSms(kind, samples[kind] as never, f);
        if (text === null) continue;
        expect(text, `${lang}/${kind}`).not.toMatch(/undefined|NaN|null/);
        expect(text.length, `${lang}/${kind}`).toBeLessThanOrEqual(140);
      }
      expect(renderReply('otp', { code: '1234' }, f)).toContain('1234');
    }
    const ru = createTextFormat('ru', 300, NOW, () => null);
    expect(renderNotificationSms('moved_later', samples.moved_later, ru)).toBe(
      'Окно перенесено на 10:30, место сохранено. Вы предупредили заранее — приоритет сохранён',
    );
    expect(ru.when(NOW + 24 * 60 * MINUTE)).toBe('завтра 09:00');
    // Подсказки на весах — что сделать, без технических слов.
    const named = createTextFormat('ru', 300, NOW, (id) => names[id as keyof typeof names] ?? null);
    expect(renderNotificationSms('platform_beam', samples.platform_beam, named)).toBe(
      'Колесо на краю весов. Проедьте чуть вперёд — встаньте на платформу целиком',
    );
    expect(renderNotificationSms('scale_changed', samples.scale_changed, named)).toBe(
      'Весовая №1 не работает. Заезжайте: Весовая №2',
    );
    expect(ru.kg(-22_500)).toBe('−22 500');
  });
});
