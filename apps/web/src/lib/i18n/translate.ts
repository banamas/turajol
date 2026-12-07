/**
 * Чистая функция перевода (без React) — используется хуком useT(), форматтерами и тестами.
 */
import type { Lang } from '@tz/shared';
import { isPlural, type Plural } from './plural';
import { resources, type Namespace, type Resources } from './resources';
import type { LeafPaths, Message, TParams } from './types';

/** Типизированный ключ: 'common.actions.save', 'driver.home.title'… */
export type TKey = { [N in Namespace]: `${N}.${LeafPaths<Resources[N]>}` }[Namespace];

export type TFunction = (key: TKey, params?: TParams) => string;

/** Теги для Intl (числа, плюралы). */
export const INTL_LOCALE: Readonly<Record<Lang, string>> = { ru: 'ru-RU', kk: 'kk-KZ', en: 'en-US' };

/** Запасная локаль для чисел: в казахском те же разделители, что в русском («24 850,5»). */
const NUMBER_FALLBACK_LOCALE = 'ru-RU';

/** Число-проба: в нём есть и разделитель тысяч, и дробная часть. */
const PROBE_NUMBER = 12345.6;

/** Разделители, которыми браузер на самом деле пишет число в этой локали. */
function numberSeparators(locale: string): { group?: string; decimal?: string } {
  const parts = new Intl.NumberFormat(locale).formatToParts(PROBE_NUMBER);
  return {
    group: parts.find((part) => part.type === 'group')?.value,
    decimal: parts.find((part) => part.type === 'decimal')?.value,
  };
}

/**
 * Локаль для Intl.NumberFormat. Если в браузере нет данных для языка, Intl молча пишет число
 * по-английски («33,280.5» — читается как 33 тонны), поэтому подставляем русский формат.
 * Спрашивать supportedLocalesOf мало: часть сборок Chromium (в том числе Electron) отвечает
 * «kk-KZ поддерживается», а форматирует всё равно по-английски. Поэтому судим по результату:
 * не-английская локаль, которая пишет «12,345.6», — без своих данных.
 */
export function numberLocale(locale: string): string {
  if (Intl.NumberFormat.supportedLocalesOf([locale]).length === 0) return NUMBER_FALLBACK_LOCALE;
  if (locale.toLowerCase().startsWith('en')) return locale;
  const { group, decimal } = numberSeparators(locale);
  return group === ',' && decimal === '.' ? NUMBER_FALLBACK_LOCALE : locale;
}

const pluralRulesCache = new Map<Lang, Intl.PluralRules>();
const numberFormatCache = new Map<Lang, Intl.NumberFormat>();

function pluralRules(lang: Lang): Intl.PluralRules {
  let rules = pluralRulesCache.get(lang);
  if (!rules) {
    rules = new Intl.PluralRules(INTL_LOCALE[lang]);
    pluralRulesCache.set(lang, rules);
  }
  return rules;
}

function formatParamNumber(lang: Lang, value: number): string {
  let format = numberFormatCache.get(lang);
  if (!format) {
    format = new Intl.NumberFormat(numberLocale(INTL_LOCALE[lang]), { maximumFractionDigits: 2 });
    numberFormatCache.set(lang, format);
  }
  return format.format(value);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function lookup(lang: Lang, key: string): Message | undefined {
  let node: unknown = resources[lang];
  for (const segment of key.split('.')) {
    if (!isRecord(node)) return undefined;
    node = node[segment];
  }
  return typeof node === 'string' || isPlural(node) ? node : undefined;
}

function selectPluralForm(lang: Lang, forms: Plural, count: TParams[string]): string {
  if (typeof count !== 'number') return forms.other;
  return forms[pluralRules(lang).select(count)] ?? forms.other;
}

const PLACEHOLDER = /\{(\w+)\}/g;

function interpolate(template: string, lang: Lang, params: TParams | undefined): string {
  if (!params) return template;
  return template.replace(PLACEHOLDER, (match, name: string) => {
    const value = params[name];
    if (value === undefined) return match;
    if (value === null) return '';
    return typeof value === 'number' ? formatParamNumber(lang, value) : value;
  });
}

const reportedMissing = new Set<string>();

function reportMissing(key: string): void {
  if (!import.meta.env.DEV || reportedMissing.has(key)) return;
  reportedMissing.add(key);
  console.warn(`[i18n] нет перевода для ключа «${key}»`);
}

/**
 * Перевод ключа. Если в выбранном языке ключа нет (не должно случаться — проверяется типами),
 * берётся русский текст, а если нет и его — сам ключ, чтобы пропуск был заметен на экране.
 */
export function translate(lang: Lang, key: TKey, params?: TParams): string {
  let messageLang = lang;
  let message = lookup(lang, key);
  if (message === undefined && lang !== 'ru') {
    messageLang = 'ru';
    message = lookup('ru', key);
  }
  if (message === undefined) {
    reportMissing(key);
    return key;
  }
  const template = typeof message === 'string' ? message : selectPluralForm(messageLang, message, params?.count);
  return interpolate(template, lang, params);
}

/** Есть ли такой ключ в словарях — для кодов, пришедших с сервера (причины, типы тревог). */
export function isTKey(key: string): key is TKey {
  return lookup('ru', key) !== undefined;
}
