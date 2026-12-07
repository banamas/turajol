/**
 * Строгий мини-парсер XML для тестов (в зависимостях нет XML-парсера). Бросает, если документ
 * не well-formed: непарные теги, сырые «<» или «&», неизвестные сущности, кавычки в атрибутах,
 * запрещённые символы, мусор после корневого элемента. Возвращает дерево с раскрытыми сущностями.
 */

export interface ParsedElement {
  name: string;
  attrs: Record<string, string>;
  children: Array<ParsedElement | string>;
}

const NAME = /^[\p{L}_][\p{L}\p{N}._:-]*/u;
const ENTITY = /&(amp|lt|gt|quot|apos|#\d+|#x[0-9a-fA-F]+);/g;
const NAMED: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const FORBIDDEN = /[\u0000-\u0008\u000B\u000C\u000E-\u001F]/;

function decodeEntities(raw: string): string {
  if (FORBIDDEN.test(raw)) throw new Error(`Forbidden control character in ${JSON.stringify(raw)}`);
  const withoutEntities = raw.replace(ENTITY, '');
  if (withoutEntities.includes('&')) throw new Error(`Raw "&" or unknown entity in ${JSON.stringify(raw)}`);
  return raw.replace(ENTITY, (_, body: string) => {
    if (body.startsWith('#x')) return String.fromCodePoint(parseInt(body.slice(2), 16));
    if (body.startsWith('#')) return String.fromCodePoint(parseInt(body.slice(1), 10));
    return NAMED[body]!;
  });
}

export function parseXml(xml: string): ParsedElement {
  let pos = 0;
  const declaration = /^<\?xml version="1\.0" encoding="UTF-8"\?>\s*/.exec(xml);
  if (declaration) pos = declaration[0].length;

  const stack: ParsedElement[] = [];
  let root: ParsedElement | null = null;

  while (pos < xml.length) {
    if (xml.startsWith('</', pos)) {
      const end = xml.indexOf('>', pos);
      const name = xml.slice(pos + 2, end).trim();
      const open = stack.pop();
      if (!open || open.name !== name) throw new Error(`Mismatched closing tag </${name}>`);
      pos = end + 1;
      if (stack.length === 0) {
        root = open;
        break;
      }
    } else if (xml[pos] === '<') {
      pos++;
      const nameMatch = NAME.exec(xml.slice(pos));
      if (!nameMatch) throw new Error(`Invalid tag name at ${pos}`);
      const element: ParsedElement = { name: nameMatch[0], attrs: {}, children: [] };
      pos += nameMatch[0].length;
      for (;;) {
        const attr = /^\s+([\p{L}_][\p{L}\p{N}._:-]*)="([^"<]*)"/u.exec(xml.slice(pos));
        if (!attr) break;
        if (attr[1]! in element.attrs) throw new Error(`Duplicate attribute ${attr[1]}`);
        element.attrs[attr[1]!] = decodeEntities(attr[2]!);
        pos += attr[0].length;
      }
      const close = /^\s*(\/?)>/.exec(xml.slice(pos));
      if (!close) throw new Error(`Malformed tag <${element.name}> at ${pos}`);
      pos += close[0].length;
      const parent = stack[stack.length - 1];
      if (parent) parent.children.push(element);
      else if (stack.length === 0 && root === null && close[1] === '/') {
        root = element;
        break;
      }
      if (close[1] !== '/') stack.push(element);
    } else {
      const next = xml.indexOf('<', pos);
      const raw = xml.slice(pos, next < 0 ? xml.length : next);
      const parent = stack[stack.length - 1];
      if (!parent) {
        if (raw.trim() !== '') throw new Error('Text outside of root element');
      } else if (raw.trim() !== '') parent.children.push(decodeEntities(raw.trim()));
      pos = next < 0 ? xml.length : next;
    }
  }
  if (!root || stack.length > 0) throw new Error('Unclosed elements');
  if (xml.slice(pos).trim() !== '') throw new Error('Content after root element');
  return root;
}

/** Найти первый элемент по пути имён: find(root, 'Body', 'Документ.…', 'Номер'). */
export function find(root: ParsedElement, ...path: string[]): ParsedElement {
  let current = root;
  for (const name of path) {
    const next = current.children.find((c): c is ParsedElement => typeof c !== 'string' && c.name === name);
    if (!next) throw new Error(`Element ${name} not found under ${current.name}`);
    current = next;
  }
  return current;
}

export function textOf(element: ParsedElement): string {
  return element.children.filter((c): c is string => typeof c === 'string').join('');
}
