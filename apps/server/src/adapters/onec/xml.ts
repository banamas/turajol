/**
 * Минимальный построитель XML для файлового обмена с 1С: элементы, атрибуты, текст.
 * Экранирование строгое: & < > в тексте, плюс " ' и переводы строк в атрибутах
 * (иначе парсер нормализует их в пробелы); символы, запрещённые в XML 1.0
 * (управляющие и одиночные суррогаты), удаляются — с ними 1С не прочитает файл вовсе.
 */

export interface XmlElement {
  readonly name: string;
  readonly attrs: Readonly<Record<string, string>>;
  readonly children: readonly XmlNode[];
}

export type XmlNode = XmlElement | string;

// Запрещённые в XML 1.0 символы: управляющие (кроме \t \n \r), U+FFFE/U+FFFF и одиночные суррогаты.
const INVALID_XML_CHARS =
  /[\u0000-\u0008\u000B\u000C\u000E-\u001F￾￿]|[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g;

export function stripInvalidXmlChars(text: string): string {
  return text.replace(INVALID_XML_CHARS, '');
}

export function escapeXmlText(text: string): string {
  return stripInvalidXmlChars(text)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/\r/g, '&#13;');
}

export function escapeXmlAttr(text: string): string {
  return escapeXmlText(text)
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;')
    .replace(/\t/g, '&#9;')
    .replace(/\n/g, '&#10;');
}

/** Элемент; null/undefined среди детей пропускаются — удобно для необязательных полей. */
export function el(
  name: string,
  attrs: Record<string, string> | null,
  ...children: ReadonlyArray<XmlNode | null | undefined>
): XmlElement {
  return { name, attrs: attrs ?? {}, children: children.filter((c): c is XmlNode => c !== null && c !== undefined) };
}

/** Документ с декларацией UTF-8 и отступами в два пробела. */
export function renderXmlDocument(root: XmlElement): string {
  return `<?xml version="1.0" encoding="UTF-8"?>\n${renderElement(root, 0)}\n`;
}

function renderElement(node: XmlElement, depth: number): string {
  const indent = '  '.repeat(depth);
  const attrs = Object.entries(node.attrs)
    .map(([key, value]) => ` ${key}="${escapeXmlAttr(value)}"`)
    .join('');
  if (node.children.length === 0) return `${indent}<${node.name}${attrs}/>`;
  const texts = node.children.filter((child): child is string => typeof child === 'string');
  if (texts.length === node.children.length) {
    return `${indent}<${node.name}${attrs}>${texts.map(escapeXmlText).join('')}</${node.name}>`;
  }
  const inner = node.children
    .map((child) => (typeof child === 'string' ? `${indent}  ${escapeXmlText(child)}` : renderElement(child, depth + 1)))
    .join('\n');
  return `${indent}<${node.name}${attrs}>\n${inner}\n${indent}</${node.name}>`;
}
