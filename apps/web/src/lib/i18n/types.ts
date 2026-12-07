/**
 * Типы словарей. Русский словарь — источник правды: ключи и форма выводятся из ru/*,
 * казахский и английский обязаны совпадать по форме (`satisfies typeof ru`).
 */
import type { Plural } from './plural';

export type Message = string | Plural;

type Join<Prefix extends string, Key extends string> = Prefix extends '' ? Key : `${Prefix}.${Key}`;

/** Все пути к листьям дерева: { a: { b: 'x' } } → 'a.b'. */
export type LeafPaths<T, Prefix extends string = ''> = {
  [K in keyof T & string]: T[K] extends Message ? Join<Prefix, K> : LeafPaths<T[K], Join<Prefix, K>>;
}[keyof T & string];

/**
 * Параметры подстановки {name}. Числа форматируются по правилам языка (разделители разрядов),
 * поэтому коды, годы и номера передавайте строкой. null → пустая строка.
 */
export type TParams = Readonly<Record<string, string | number | null | undefined>>;
