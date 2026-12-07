import { LANGS } from '@tz/shared';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { isPlural, plural } from './plural';
import { resources } from './resources';
import { isTKey, numberLocale, translate } from './translate';

/** Все пути к листьям словаря — для проверки, что kk/en совпадают с ru и в рантайме. */
function leafPaths(tree: unknown, prefix = ''): string[] {
  if (typeof tree === 'string' || isPlural(tree)) return [prefix];
  if (typeof tree !== 'object' || tree === null) return [];
  return Object.entries(tree).flatMap(([key, value]) => leafPaths(value, prefix ? `${prefix}.${key}` : key));
}

describe('словари', () => {
  it('kk и en содержат ровно те же ключи, что ru', () => {
    const ruKeys = leafPaths(resources.ru).sort();
    for (const lang of LANGS) expect(leafPaths(resources[lang]).sort()).toEqual(ruKeys);
  });

  it('казахский — только кириллица (кроме международных сокращений и самоназвания English)', () => {
    // Международные сокращения, названия браузеров и технические адреса пишутся латиницей и в казахском.
    // TuraJol — название продукта, пишется латиницей на всех языках (как на логотипе).
    const allowed = new Set(['English', 'localhost', 'Chrome', 'Edge', 'Zoom', 'Teams', 'Modbus', 'Wi', 'Fi', 'TuraJol']);
    // Аббревиатуры латиницей (SMS, QR, GPS, HTTP, CSV, CUSUM…) допустимы — так их пишут и по-казахски.
    const isAcronym = (word: string) => /^[A-Z]{2,6}$/.test(word);
    for (const path of leafPaths(resources.kk)) {
      const text = translate('kk', path as Parameters<typeof translate>[1]);
      const latinWords = text
        .replace(/\{\w+\}/g, '')
        // команды и пути в «ёлочках» (например, «node scripts/x.mjs») не переводятся
        .replace(/«[^»]*[/.][^»]*»/g, '')
        .replace(/https?:\/\/\S+/g, '')
        .match(/[A-Za-z]+/g)
        ?.filter((word) => !allowed.has(word) && !isAcronym(word));
      expect(latinWords ?? [], `kk: ${path}`).toEqual([]);
    }
  });
});

describe('translate', () => {
  it('подставляет параметры и форматирует числа по языку', () => {
    expect(translate('ru', 'common.loadBar.count', { booked: 4, capacity: 6 })).toBe('4 из 6');
    expect(translate('kk', 'common.loadBar.count', { booked: 4, capacity: 6 })).toBe('6 ішінен 4');
    expect(translate('en', 'common.topbar.subtitle', { plant: 'Cement plant' })).toBe('Truck flow control · Cement plant');
    expect(translate('ru', 'common.relative.in', { duration: '40 мин' })).toBe('через 40 мин');
  });

  it('оставляет неизвестный плейсхолдер видимым, null превращает в пустую строку', () => {
    expect(translate('ru', 'common.auth.title')).toBe('Вход: {role}');
    expect(translate('ru', 'common.auth.title', { role: null })).toBe('Вход: ');
  });

  it('возвращает ключ, если перевода нет', () => {
    expect(isTKey('common.nope')).toBe(false);
    expect(isTKey('common.actions.save')).toBe(true);
  });
});

describe('numberLocale', () => {
  const RealNumberFormat = Intl.NumberFormat;

  /**
   * Сборка Chromium без казахских данных (так ведёт себя Electron): supportedLocalesOf отвечает
   * «kk-KZ есть», а форматирует по-английски — «12,345.6».
   */
  class StrippedKazakhNumberFormat extends RealNumberFormat {
    constructor(locales?: string | string[], options?: Intl.NumberFormatOptions) {
      const asked = Array.isArray(locales) ? locales[0] : locales;
      super(asked?.startsWith('kk') ? 'en-US' : locales, options);
    }
  }

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('берёт локаль языка, если браузер знает её разделители', () => {
    expect(numberLocale('ru-RU')).toBe('ru-RU');
    expect(numberLocale('kk-KZ')).toBe('kk-KZ');
    expect(numberLocale('en-US')).toBe('en-US');
  });

  it('без данных для языка — русский формат, а не английский', () => {
    expect(numberLocale('xx-YY')).toBe('ru-RU');
  });

  it('казахский «есть», но пишет по-английски — тоже русский формат', () => {
    vi.stubGlobal('Intl', Object.create(Intl, { NumberFormat: { value: StrippedKazakhNumberFormat } }));
    expect(Intl.NumberFormat.supportedLocalesOf(['kk-KZ'])).toEqual(['kk-KZ']);
    expect(new Intl.NumberFormat('kk-KZ').format(33280.5)).toBe('33,280.5');
    expect(numberLocale('kk-KZ')).toBe('ru-RU');
    expect(numberLocale('en-US')).toBe('en-US');
  });
});

describe('plural', () => {
  const trucks = {
    ru: plural({ one: '{count} машина', few: '{count} машины', many: '{count} машин', other: '{count} машины' }),
    en: plural({ one: '{count} truck', other: '{count} trucks' }),
  };

  it('выбирает форму по Intl.PluralRules', () => {
    const rules = new Intl.PluralRules('ru-RU');
    const pick = (count: number) => (trucks.ru[rules.select(count)] ?? trucks.ru.other).replace('{count}', String(count));
    expect(pick(1)).toBe('1 машина');
    expect(pick(3)).toBe('3 машины');
    expect(pick(5)).toBe('5 машин');
    expect(pick(21)).toBe('21 машина');
  });

  it('метка плюрала не путается с группой ключей, где есть «other»', () => {
    expect(isPlural(trucks.en)).toBe(true);
    expect(isPlural({ other: 'Другое' })).toBe(false);
  });
});
