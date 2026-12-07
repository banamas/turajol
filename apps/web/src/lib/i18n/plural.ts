/**
 * Плюралы. Сообщение-плюрал — объект форм по категориям Intl.PluralRules с невидимой меткой,
 * поэтому его нельзя спутать с вложенной группой ключей (даже если в группе есть ключ `other`).
 */

/** Формы множественного числа по категориям Intl.PluralRules. `other` обязательна всегда. */
export interface PluralForms {
  zero?: string;
  one?: string;
  two?: string;
  few?: string;
  many?: string;
  other: string;
}

export const PLURAL_MARK: unique symbol = Symbol('tz.i18n.plural');

export type Plural = PluralForms & { readonly [PLURAL_MARK]: true };

/**
 * Создаёт плюрал. Пример (ru):
 *   trucks: plural({ one: '{count} машина', few: '{count} машины', many: '{count} машин', other: '{count} машины' })
 * Казахскому и английскому обычно хватает `one` и `other`.
 */
export function plural(forms: PluralForms): Plural {
  return { ...forms, [PLURAL_MARK]: true };
}

export function isPlural(value: unknown): value is Plural {
  return typeof value === 'object' && value !== null && PLURAL_MARK in value;
}
