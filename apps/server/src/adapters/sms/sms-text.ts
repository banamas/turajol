/**
 * Текст SMS: кодировки и длина.
 *
 * Кириллица (русский и казахский) не помещается в GSM-7, поэтому почти все сообщения
 * водителям идут в UCS-2: 70 символов в одном SMS, 67 — в каждой части склеиваемого
 * длинного SMS. Латиница и цифры укладываются в GSM-7: 160 / 153.
 */

export const UCS2_SINGLE_UNITS = 70;
const UCS2_PART_UNITS = 67;
const GSM7_SINGLE_SEPTETS = 160;
const GSM7_PART_SEPTETS = 153;

/** Базовый алфавит GSM 03.38 (без ESC). */
const GSM7_BASIC = new Set(
  '@£$¥èéùìòÇ\nØø\rÅåΔ_ΦΓΛΩΠΨΣΘΞÆæßÉ !"#¤%&\'()*+,-./0123456789:;<=>?¡ABCDEFGHIJKLMNOPQRSTUVWXYZÄÖÑÜ§¿abcdefghijklmnopqrstuvwxyzäöñüà',
);
/** Расширение GSM 03.38: каждый символ занимает два септета (ESC + код). */
const GSM7_EXTENSION = new Set('^{}\\[~]|€\f');

export interface SmsSegments {
  encoding: 'gsm7' | 'ucs2';
  parts: number;
}

/** Сколько SMS тарифицирует оператор за такой текст. */
export function countSmsSegments(text: string): SmsSegments {
  let septets = 0;
  for (const ch of text) {
    if (GSM7_BASIC.has(ch)) septets += 1;
    else if (GSM7_EXTENSION.has(ch)) septets += 2;
    else return { encoding: 'ucs2', parts: partsFor(text.length, UCS2_SINGLE_UNITS, UCS2_PART_UNITS) };
  }
  return { encoding: 'gsm7', parts: partsFor(septets, GSM7_SINGLE_SEPTETS, GSM7_PART_SEPTETS) };
}

function partsFor(units: number, single: number, perPart: number): number {
  return units <= single ? 1 : Math.ceil(units / perPart);
}

/** Текст → UCS-2 в шестнадцатеричном виде (как ждёт модем при AT+CSCS="UCS2"). */
export function encodeUcs2Hex(text: string): string {
  let hex = '';
  for (let i = 0; i < text.length; i++) hex += text.charCodeAt(i).toString(16).toUpperCase().padStart(4, '0');
  return hex;
}

/**
 * Режет длинный текст на самостоятельные SMS по maxUnits кодовых единиц UTF-16,
 * по возможности по границе слова, и нумерует части «(1/2) …».
 * Текстовый режим модема не умеет склеиваемые SMS (для этого нужен заголовок UDH в PDU-режиме),
 * поэтому части приходят отдельными сообщениями — нумерация помогает водителю их прочитать.
 */
export function splitSmsText(text: string, maxUnits = UCS2_SINGLE_UNITS): string[] {
  if (text.length <= maxUnits) return [text];
  // Префикс «(9/9) » — 6 символов; для 10+ частей место под префикс растёт.
  let parts = chunkByWords(text, maxUnits - 6);
  if (parts.length >= 10) parts = chunkByWords(text, maxUnits - 8);
  return parts.map((part, i) => `(${i + 1}/${parts.length}) ${part}`);
}

function chunkByWords(text: string, limit: number): string[] {
  const chunks: string[] = [];
  let rest = text.trim();
  while (rest.length > limit) {
    let cut = rest.lastIndexOf(' ', limit);
    if (cut <= limit / 2) cut = limit; // длинное «слово» (ссылка) — режем как есть
    if (isHighSurrogate(rest.charCodeAt(cut - 1))) cut--; // не разрываем эмодзи пополам
    chunks.push(rest.slice(0, cut).trimEnd());
    rest = rest.slice(cut).trimStart();
  }
  if (rest.length > 0) chunks.push(rest);
  return chunks;
}

function isHighSurrogate(code: number): boolean {
  return code >= 0xd800 && code <= 0xdbff;
}
