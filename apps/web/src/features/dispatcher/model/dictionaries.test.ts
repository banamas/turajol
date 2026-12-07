/**
 * Словари диспетчера закрывают все коды контракта: тип тревоги или причина решения без текста —
 * это «alerts.overload.title» на проекторе жюри. Коды берём из @tz/shared, чтобы новый код сразу ловился тестом.
 */
import { AI_DECISION_KINDS, ALERT_SEVERITIES, ALERT_STATUSES, ALERT_TYPES, AI_DECISION_STATUSES, AI_MODES, LANGS, REASON_CODES } from '@tz/shared';
import { describe, expect, it } from 'vitest';
import { isTKey, translate } from '@/lib/i18n';

const PLACEHOLDER = /\{\w+\}/;

function expectKeys(keys: readonly string[]): void {
  const missing = keys.filter((key) => !isTKey(key));
  expect(missing).toEqual([]);
}

describe('словари alerts, reasons, dispatcher', () => {
  it('у каждого типа тревоги есть заголовок, подробности и простой текст', () => {
    expectKeys(ALERT_TYPES.flatMap((type) => [`alerts.${type}.title`, `alerts.${type}.text`, `alerts.${type}.plain`]));
    expectKeys(ALERT_SEVERITIES.map((s) => `alerts.severity.${s}`));
    expectKeys(ALERT_STATUSES.map((s) => `alerts.status.${s}`));
  });

  it('простые тексты тревог и фразы для водителя не требуют параметров', () => {
    for (const lang of LANGS) {
      for (const type of ALERT_TYPES) {
        const key = `alerts.${type}.plain`;
        if (isTKey(key)) expect(translate(lang, key)).not.toMatch(PLACEHOLDER);
      }
      for (const code of REASON_CODES) {
        const key = `reasons.driver.${code}`;
        if (isTKey(key)) expect(translate(lang, key)).not.toMatch(PLACEHOLDER);
      }
    }
  });

  it('у каждой причины есть короткая метка и фраза для водителя', () => {
    expectKeys(REASON_CODES.flatMap((code) => [`reasons.short.${code}`, `reasons.driver.${code}`]));
  });

  it('виды и статусы решений, режимы ИИ подписаны', () => {
    expectKeys(AI_DECISION_KINDS.map((kind) => `dispatcher.decisions.kind.${kind}`));
    expectKeys(AI_DECISION_STATUSES.map((status) => `dispatcher.decisions.status.${status}`));
    expectKeys(AI_MODES.flatMap((mode) => [`dispatcher.settings.modes.${mode}.label`, `dispatcher.settings.modes.${mode}.description`]));
  });

  it('собирает фразу журнала как в питче', () => {
    const action = translate('ru', 'reasons.done.move_later', { plate: '245 KZA 02', from: '10:30', to: '11:30' });
    const because = translate('ru', 'reasons.because.late_predicted', { eta: '11:12', risk: 'высокий' });
    const guarantee = translate('ru', 'reasons.guarantee.place_kept');
    expect(translate('ru', 'reasons.sentenceWithGuarantee', { action, because, guarantee })).toBe(
      'Перенёс 245 KZA 02 с 10:30 на 11:30: по пробкам приезд ≈11:12 (риск опоздания высокий). Место сохранено, других не сдвигали.',
    );
  });
});
