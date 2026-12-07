/**
 * Тексты тревог с цифрами: имена параметров — как пишет сервер, знак расхождения — как на весовой и в отчёте.
 */
import type { AlertDTO, Lang, Params } from '@tz/shared';
import { describe, expect, it } from 'vitest';
import { createFormatter } from '@/lib/format';
import { translate } from '@/lib/i18n';
import { DEMO_NOW } from '../model/fixtures';
import { alertDetails, type AlertContext } from './alertText';

const context = (lang: Lang): AlertContext => {
  const t: AlertContext['t'] = (key, params) => translate(lang, key, params);
  return {
    t,
    f: createFormatter({ lang, utcOffsetMin: 300, t }),
    now: DEMO_NOW,
    visit: undefined,
    material: undefined,
    forecast: undefined,
    materialName: (id) => id,
    supplierName: (id) => id,
    lateThreshold: 0.8,
  };
};

const alert = (type: AlertDTO['type'], params: Params): AlertDTO => ({
  id: 'a1',
  at: DEMO_NOW,
  type,
  severity: 'warning',
  status: 'open',
  visitId: null,
  plate: null,
  materialId: null,
  supplierId: null,
  params,
  ackBy: null,
  ackAt: null,
});

/** Intl ставит неразрывные пробелы — в ожиданиях пишем обычные. */
const plain = (text: string) => text.replace(/[  ]/g, ' ');

describe('тексты тревог', () => {
  it('перегруз: читает параметры сервера grossKg / maxGrossKg / overloadKg', () => {
    const text = alertDetails(alert('overload', { grossKg: 44_500, maxGrossKg: 40_000, overloadKg: 4_500 }), context('ru'));
    expect(plain(text)).toBe('Брутто 44 500 кг при пределе 40 000 кг: лишние 4 500 кг. Водителя предупредили о штрафе на трассе.');
  });

  it('перегруз без предела — простой текст, а не «{limit}»', () => {
    const text = alertDetails(alert('overload', { grossKg: 44_500 }), context('ru'));
    expect(text).toBe(translate('ru', 'alerts.overload.plain'));
  });

  it('приписка в накладной — простыми словами: сколько привёз и на сколько меньше', () => {
    const params: Params = { declaredKg: 30_000, netKg: 28_800, diffKg: 1_200, diffPct: 4, toleranceKg: 300, kzt: 5_400 };
    const text = plain(alertDetails(alert('weight_discrepancy', params), context('ru')));
    expect(text).toBe('Привёз 28 800 кг — на 1 200 кг меньше, чем в накладной (30 000 кг); допуск 300 кг. Переплата ≈5 400 ₸.');
  });

  it('привёз больше, чем в накладной — так и пишем, без минусов', () => {
    const params: Params = { declaredKg: 30_000, netKg: 30_600, diffKg: -600, toleranceKg: 300 };
    expect(plain(alertDetails(alert('weight_discrepancy', params), context('ru')))).toBe(
      'Привёз 30 600 кг — на 600 кг больше, чем в накладной (30 000 кг); допуск 300 кг.',
    );
  });

  it('риск опоздания — словом, а не процентом', () => {
    const params: Params = { etaAt: DEMO_NOW + 3_600_000, pLate: 0.86, slotStart: DEMO_NOW, slotEnd: DEMO_NOW + 1_800_000 };
    const text = alertDetails(alert('late_risk', params), context('ru'));
    expect(text).toBe('Приедет 11:00, окно 10:00–10:30: риск опоздания высокий.');
    expect(text).not.toMatch(/%/);
  });

  describe('весы', () => {
    const SCALES: Readonly<Record<string, string>> = { wb1: 'Весы №1', wb2: 'Весы №2' };
    const withScales = (lang: Lang): AlertContext => ({ ...context(lang), pointName: (id) => SCALES[id] ?? id });

    it('колесо на краю — какие весы и что уже сказали водителю', () => {
      const params: Params = { scaleId: 'wb1', beam: 'entry', kg: 29_780, blockedSec: 21, driverNotified: true };
      expect(alertDetails(alert('platform_beam', params), withScales('ru'))).toBe(
        'Весы №1: машина стоит не целиком — вес не записываем, он был бы занижен. Водителю отправлено: «проедьте чуть вперёд». Не помогло — скажите по громкой связи.',
      );
    });

    it('колесо на краю, а чья машина — неизвестно: не пишем, что водителю что-то отправили', () => {
      const params: Params = { scaleId: 'wb1', beam: 'exit', kg: 29_780, blockedSec: 21, driverNotified: false };
      const text = alertDetails(alert('platform_beam', params), withScales('ru'));
      expect(text).toContain('сдайте чуть назад');
      expect(text).not.toContain('отправлено');
    });

    it('без названия весов — простой текст без «{scale}»', () => {
      const text = alertDetails(alert('platform_beam', { scaleId: 'wb1', beam: 'entry' }), context('ru'));
      expect(text).toBe(translate('ru', 'alerts.platform_beam.plain'));
    });

    it('весы без связи — куда ушла очередь и что с машиной на платформе', () => {
      const params: Params = { scaleId: 'wb1', toScaleId: 'wb2', rerouted: 3, onPlatformPlate: '245KZA02' };
      const text = plain(alertDetails(alert('scale_offline', params), withScales('ru')));
      expect(text).toContain('3 машины из очереди направлены на другие весы (Весы №2)');
      expect(text).toContain('Машина 245 KZA 02 на платформе');
    });
  });
});
