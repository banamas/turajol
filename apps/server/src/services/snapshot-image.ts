/**
 * Кадр, присланный ANPR-камерой вместе с распознаванием (вебхук POST /api/hw/anpr):
 *  - imageBase64 — JPEG или PNG до 3 МБ: проверяем сигнатуру и размер, читаем ширину и высоту из
 *    заголовка файла (им верим больше, чем полям imageWidth/imageHeight);
 *  - imageUrl — ссылка на кадр в камере/регистраторе (только http/https), храним как есть.
 * Битый кадр — ошибка валидации: интегратор увидит её при пусконаладке, а не через месяц.
 * Углы номера приводятся к порядку TL, TR, BR, BL; невыпуклые или за кадром — отбрасываются
 * (кадр сохраняется без вырезки номера).
 */
import { ANPR_IMAGE_MAX_BYTES } from '@tz/shared';
import type { CameraFrame } from '../adapters';
import { toPlateQuad } from '../adapters/camera/demo-frame';
import { AppError } from '../core/errors';

/** Предел файла кадра — из контракта вебхука (там же — предел длины base64). */
export const MAX_SNAPSHOT_BYTES = ANPR_IMAGE_MAX_BYTES;

export type SnapshotMime = 'image/jpeg' | 'image/png';

export interface DecodedImage {
  bytes: Buffer;
  mime: SnapshotMime;
  width: number;
  height: number;
}

export interface AnprFrameInput {
  imageUrl?: string;
  imageBase64?: string;
  plateQuad?: [number, number][];
  imageWidth?: number;
  imageHeight?: number;
}

const DATA_URL_PREFIX = /^data:image\/[a-z.+-]+;base64,/i;
const BASE64_BODY = /^[A-Za-z0-9+/_-]*={0,2}$/;
const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

/** Кадр из полей вебхука; null — камера кадр не прислала. Снимок в base64 важнее ссылки: он не пропадёт из камеры. */
export function anprFrame(input: AnprFrameInput): CameraFrame | null {
  if (input.imageBase64 !== undefined && input.imageBase64 !== '') {
    const image = decodeSnapshotImage(input.imageBase64);
    return { kind: 'image', ...image, plateQuad: toPlateQuad(input.plateQuad, image) };
  }
  if (input.imageUrl !== undefined) {
    const size = { width: input.imageWidth ?? 0, height: input.imageHeight ?? 0 };
    return { kind: 'url', url: requireHttpUrl(input.imageUrl), ...size, plateQuad: toPlateQuad(input.plateQuad, size) };
  }
  return null;
}

export function decodeSnapshotImage(base64: string): DecodedImage {
  const body = base64.replace(DATA_URL_PREFIX, '').replace(/\s+/g, '');
  if (!BASE64_BODY.test(body)) throw invalid('imageBase64 is not valid base64');
  // Декодер Node принимает и обычный алфавит base64, и URL-безопасный (-, _).
  const bytes = Buffer.from(body, 'base64');
  if (bytes.length === 0) throw invalid('imageBase64 is empty');
  if (bytes.length > MAX_SNAPSHOT_BYTES) {
    throw invalid(`Snapshot is ${bytes.length} bytes, the limit is 3 MB (${MAX_SNAPSHOT_BYTES} bytes)`);
  }
  const mime = sniffImage(bytes);
  if (mime === null) throw invalid('Snapshot must be a JPEG or PNG image');
  const size = mime === 'image/png' ? pngSize(bytes) : jpegSize(bytes);
  if (size === null) throw invalid(`Snapshot ${mime} has no readable image header`);
  return { bytes, mime, ...size };
}

/** Тип по сигнатуре файла; null — не JPEG и не PNG. */
export function sniffImage(bytes: Buffer): SnapshotMime | null {
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'image/jpeg';
  if (bytes.length >= PNG_SIGNATURE.length && bytes.subarray(0, PNG_SIGNATURE.length).equals(PNG_SIGNATURE)) {
    return 'image/png';
  }
  return null;
}

/** PNG: сразу после сигнатуры идёт блок IHDR — ширина и высота по 4 байта. */
function pngSize(bytes: Buffer): { width: number; height: number } | null {
  if (bytes.length < 24 || bytes.toString('latin1', 12, 16) !== 'IHDR') return null;
  return positive(bytes.readUInt32BE(16), bytes.readUInt32BE(20));
}

/**
 * JPEG: идём по сегментам до заголовка кадра SOFn (C0–CF, кроме C4/C8/CC — это таблицы и
 * расширения), в нём высота и ширина по 2 байта. Скан (SOS) раньше SOF — файл битый.
 */
function jpegSize(bytes: Buffer): { width: number; height: number } | null {
  let i = 2;
  while (i + 4 <= bytes.length) {
    if (bytes[i] !== 0xff) return null;
    const marker = bytes[i + 1]!;
    if (marker === 0xff) {
      i += 1; // байт-заполнитель
      continue;
    }
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd8)) {
      i += 2; // маркеры без длины
      continue;
    }
    if (marker === 0xd9 || marker === 0xda) return null;
    const length = bytes.readUInt16BE(i + 2);
    const isFrameHeader = marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc;
    if (isFrameHeader) {
      if (i + 9 > bytes.length) return null;
      return positive(bytes.readUInt16BE(i + 7), bytes.readUInt16BE(i + 5));
    }
    i += 2 + length;
  }
  return null;
}

function positive(width: number, height: number): { width: number; height: number } | null {
  return width > 0 && height > 0 ? { width, height } : null;
}

function requireHttpUrl(url: string): string {
  const parsed = URL.canParse(url) ? new URL(url) : null;
  if (parsed === null || (parsed.protocol !== 'http:' && parsed.protocol !== 'https:')) {
    throw invalid('imageUrl must be an http(s) link');
  }
  return parsed.toString();
}

function invalid(message: string): AppError {
  return new AppError('validation', message, { field: 'image' });
}
