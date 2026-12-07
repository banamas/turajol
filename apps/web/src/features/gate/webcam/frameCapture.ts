/**
 * Захват кадров с <video>: вырезание номера по рамке-подсказке (для OCR) и уменьшенный кадр (для QR).
 * Детектор номера не нужен: охранник (или жюри) подносит табличку к рамке на экране.
 */
import jsQR from 'jsqr';
import { PLATE_ASPECT, PLATE_CAP_SHARE, PLATE_FLAG_SHARE } from '../plateGeometry';
import { grayToRgba, preprocessPlate } from './imageOps';

/** Рамка-подсказка занимает 70 % ширины кадра по центру; высота — по пропорции таблички. */
export const GUIDE_WIDTH_SHARE = 0.7;
/** Высота символа после масштабирования: ~50 px — оптимум для Tesseract (research §5.1). */
const TARGET_CAP_PX = 48;
const MIN_SCALE = 0.5;
const MAX_SCALE = 3;
/** Белые поля вокруг номера: Tesseract хуже читает символы, прижатые к краю изображения. */
const PADDING_SHARE = 0.06;
/** QR ищем на уменьшенном кадре: так быстрее, а QR на экране телефона крупный. */
const QR_MAX_WIDTH = 640;

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export function guideRect(videoWidth: number, videoHeight: number): Rect {
  const width = videoWidth * GUIDE_WIDTH_SHARE;
  const height = Math.min(videoHeight, width / PLATE_ASPECT);
  return { x: (videoWidth - width) / 2, y: (videoHeight - height) / 2, width, height };
}

function context2d(canvas: HTMLCanvasElement): CanvasRenderingContext2D {
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) throw new Error('Canvas 2D недоступен');
  return ctx;
}

function videoReady(video: HTMLVideoElement): boolean {
  return video.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA && video.videoWidth > 0;
}

/**
 * Вырезает номер из кадра в `snapshot` (цветной, увеличенный — для «снимка» охраннику)
 * и кладёт подготовленное ч/б изображение с белыми полями в `output` (его и читает OCR).
 */
export function capturePlate(
  video: HTMLVideoElement,
  snapshot: HTMLCanvasElement,
  output: HTMLCanvasElement,
): boolean {
  if (!videoReady(video)) return false;
  const crop = guideRect(video.videoWidth, video.videoHeight);
  const scale = Math.min(MAX_SCALE, Math.max(MIN_SCALE, TARGET_CAP_PX / (crop.height * PLATE_CAP_SHARE)));
  const width = Math.round(crop.width * scale);
  const height = Math.round(crop.height * scale);

  snapshot.width = width;
  snapshot.height = height;
  const snapshotCtx = context2d(snapshot);
  snapshotCtx.imageSmoothingQuality = 'high';
  snapshotCtx.drawImage(video, crop.x, crop.y, crop.width, crop.height, 0, 0, width, height);

  const pixels = snapshotCtx.getImageData(0, 0, width, height);
  const processed = preprocessPlate(pixels.data, width, height, { flagFieldShare: PLATE_FLAG_SHARE });

  const pad = Math.round(height * PADDING_SHARE * 2);
  output.width = width + pad * 2;
  output.height = height + pad * 2;
  const outputCtx = context2d(output);
  outputCtx.fillStyle = '#ffffff';
  outputCtx.fillRect(0, 0, output.width, output.height);
  outputCtx.putImageData(new ImageData(grayToRgba(processed), width, height), pad, pad);
  return true;
}

/** Ищет QR-код во всём кадре; возвращает его текст или null. */
export function scanQr(video: HTMLVideoElement, scratch: HTMLCanvasElement): string | null {
  if (!videoReady(video)) return null;
  const scale = Math.min(1, QR_MAX_WIDTH / video.videoWidth);
  const width = Math.round(video.videoWidth * scale);
  const height = Math.round(video.videoHeight * scale);
  scratch.width = width;
  scratch.height = height;
  const ctx = context2d(scratch);
  ctx.drawImage(video, 0, 0, width, height);
  const { data } = ctx.getImageData(0, 0, width, height);
  return jsQR(data, width, height, { inversionAttempts: 'dontInvert' })?.data ?? null;
}
