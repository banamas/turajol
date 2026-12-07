import { HOUR, MINUTE, type Lang } from '@tz/shared';
import { describe, expect, it } from 'vitest';
import { createFormatter } from './format';
import { numberLocale, translate } from './i18n/translate';

const OFFSET = 300; // UTC+5
/** 29.11.2026 09:45:07 по заводу. */
const AT = Date.UTC(2026, 10, 29, 4, 45, 7);

const formatter = (lang: Lang) =>
  createFormatter({ lang, utcOffsetMin: OFFSET, t: (key, params) => translate(lang, key, params) });

/** Intl ставит неразрывные пробелы — в ожиданиях пишем обычные. */
const plain = (text: string) => text.replace(/[  ]/g, ' ');

describe('время завода', () => {
  const f = formatter('ru');

  it('показывает время и дату в поясе завода, а не устройства', () => {
    expect(f.time(AT)).toBe('09:45');
    expect(f.timeWithSeconds(AT)).toBe('09:45:07');
    expect(f.date(AT)).toBe('29.11.2026');
    expect(f.dateShort(AT)).toBe('29.11');
    expect(f.window(AT, AT + 30 * MINUTE)).toBe('09:45–10:15');
  });

  it('называет день относительно «сейчас» по заводу', () => {
    expect(f.dayLabel(AT, AT)).toBe('сегодня');
    expect(f.dayLabel(AT + 24 * HOUR, AT)).toBe('завтра');
    expect(f.dayLabel(AT - 24 * HOUR, AT)).toBe('вчера');
    expect(f.dayLabel(AT + 72 * HOUR, AT)).toBe('02.12.2026');
    expect(f.dateTime(AT + 24 * HOUR, AT)).toBe('завтра, 09:45');
  });
});

describe('длительности и «через сколько»', () => {
  it('ru / kk / en', () => {
    const duration = 71 * MINUTE;
    expect(formatter('ru').duration(duration)).toBe('1 ч 11 мин');
    expect(formatter('kk').duration(duration)).toBe('1 сағ 11 мин');
    expect(formatter('en').duration(duration)).toBe('1 h 11 min');
    expect(formatter('ru').minutes(45)).toBe('45 мин');
    expect(formatter('ru').minutes(120)).toBe('2 ч');
    expect(formatter('ru').duration(10_000)).toBe('меньше минуты');
  });

  it('относительное время', () => {
    const f = formatter('ru');
    expect(f.relative(AT + 40 * MINUTE, AT)).toBe('через 40 мин');
    expect(f.relative(AT - 90 * MINUTE, AT)).toBe('1 ч 30 мин назад');
    expect(f.relative(AT + 20_000, AT)).toBe('сейчас');
    expect(formatter('kk').relative(AT + 40 * MINUTE, AT)).toBe('40 мин кейін');
    expect(formatter('en').relative(AT - 5 * MINUTE, AT)).toBe('5 min ago');
  });
});

describe('вес, деньги, проценты', () => {
  const f = formatter('ru');

  it('вес и тонны', () => {
    expect(plain(f.kg(24_850))).toBe('24 850 кг');
    expect(plain(f.kgSigned(150))).toBe('+150 кг');
    expect(plain(f.kgSigned(-150))).toMatch(/^[-−]150 кг$/);
    expect(plain(f.tonnes(1_250))).toBe('1 250 т');
    expect(plain(f.kgAsTonnes(24_850))).toBe('24,9 т');
  });

  it('тенге и проценты', () => {
    expect(plain(f.kzt(1_250_000))).toBe('1 250 000 ₸');
    expect(plain(f.percent(85))).toBe('85 %');
    expect(plain(formatter('en').percent(85))).toBe('85%');
    expect(plain(f.percentSigned(0.6))).toBe('+0,6 %');
  });

  it('госномер и телефон', () => {
    expect(f.plate('245kza02')).toBe('245 KZA 02');
    expect(f.phone('87011234567')).toBe('+7 701 123 45 67');
  });
});

describe('локаль чисел', () => {
  it('без данных для языка в браузере берёт русский формат, а не английский', () => {
    expect(numberLocale('xx-YY')).toBe('ru-RU');
    expect(numberLocale('kk-KZ')).toBe('kk-KZ');
    expect(new Intl.NumberFormat(numberLocale('xx-YY')).format(24850.5)).toBe(
      new Intl.NumberFormat('ru-RU').format(24850.5),
    );
  });
});
