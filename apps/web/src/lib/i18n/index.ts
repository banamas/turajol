/**
 * Локализация «Тура Жол»: ru (источник правды), kk (только кириллица), en.
 *
 * КАК ПОЛЬЗОВАТЬСЯ (для владельцев фич)
 *
 *  1. Тексты фичи лежат в своём неймспейсе: locales/ru/<ns>.ts, locales/kk/<ns>.ts, locales/en/<ns>.ts.
 *     Правьте только свои три файла. ru — обычный объект `export default { ... }`;
 *     kk и en заканчиваются на `satisfies typeof ru` — TypeScript сам укажет пропущенные и лишние ключи.
 *
 *  2. В компоненте: `const t = useT(); t('driver.home.title')`. Ключ типизирован: 'неймспейс.путь.к.листу'.
 *     Динамический ключ: t(`common.visitStatus.${visit.status}`) — тоже проверяется типами.
 *     Код с сервера, которого может не быть в словаре: `isTKey(key) ? t(key) : fallback`.
 *
 *  3. Подстановки: '{name}' в тексте → t('x.y', { name: 'Айгерим' }).
 *     Числа подставляются с разделителями разрядов языка (1 250), поэтому годы, номера и коды
 *     передавайте строкой. Время, вес, деньги — заранее форматируйте через useFormat().
 *
 *  4. ПЛЮРАЛЫ — объектная форма через plural() и параметр {count}:
 *       // ru
 *       trucks: plural({ one: '{count} машина', few: '{count} машины', many: '{count} машин', other: '{count} машины' }),
 *       // kk
 *       trucks: plural({ one: '{count} көлік', other: '{count} көлік' }),
 *       // en
 *       trucks: plural({ one: '{count} truck', other: '{count} trucks' }),
 *     Вызов: t('dispatcher.queue.trucks', { count: 5 }) → «5 машин». Форма выбирается по Intl.PluralRules
 *     языка (ru: one/few/many/other, kk и en: one/other); `other` обязательна всегда.
 *
 *  5. Язык: useLang() → { lang, setLang }. Хранится в localStorage 'tz.lang', по умолчанию ru.
 *     Названия языков (Қазақша / Русский / English) не переводятся — см. LANG_OPTIONS.
 */
import type { Lang } from '@tz/shared';

export { I18nProvider, useLang, useT, isLang, readStoredLang } from './I18nProvider';
export { plural, isPlural, type Plural, type PluralForms } from './plural';
export { translate, isTKey, INTL_LOCALE, type TFunction, type TKey } from './translate';
export type { Namespace, Resources } from './resources';
export type { TParams } from './types';

/** Языки в порядке показа в переключателе: государственный язык первым. Самоназвания не переводятся. */
export const LANG_OPTIONS: ReadonlyArray<{ lang: Lang; label: string; short: string }> = [
  { lang: 'kk', label: 'Қазақша', short: 'ҚАЗ' },
  { lang: 'ru', label: 'Русский', short: 'РУС' },
  { lang: 'en', label: 'English', short: 'ENG' },
];

/** Текст справочника ({ ru, kk, en }) на нужном языке. */
export function localized(text: Readonly<Record<Lang, string>>, lang: Lang): string {
  return text[lang] || text.ru;
}
