/**
 * Рисование значков и текстур карты в canvas: общий холст, растягиваемые картинки (подложка номера),
 * мелкие помощники фигур и цвета.
 */

export interface IconImage {
  readonly width: number;
  readonly height: number;
  readonly data: Uint8ClampedArray;
  /** Сколько физических пикселей картинки на один CSS-пиксель. */
  readonly pixelRatio: number;
  /** Растягиваемые полосы и область текста (для icon-text-fit), в физических пикселях картинки. */
  readonly stretchX?: [number, number][];
  readonly stretchY?: [number, number][];
  readonly content?: [number, number, number, number];
}

export type Draw = (ctx: CanvasRenderingContext2D) => void;

/** Картинка width × height CSS-пикселей с плотностью ratio; draw рисует в CSS-пикселях. */
export function renderImage(width: number, height: number, ratio: number, draw: Draw): IconImage | null {
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(width * ratio));
  canvas.height = Math.max(1, Math.round(height * ratio));
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return null;
  ctx.scale(ratio, ratio);
  draw(ctx);
  const image = ctx.getImageData(0, 0, canvas.width, canvas.height);
  return { width: canvas.width, height: canvas.height, data: image.data, pixelRatio: ratio };
}

export function roundedRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
  const rr = Math.max(0, Math.min(r, w / 2, h / 2));
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.arcTo(x + w, y, x + w, y + h, rr);
  ctx.arcTo(x + w, y + h, x, y + h, rr);
  ctx.arcTo(x, y + h, x, y, rr);
  ctx.arcTo(x, y, x + w, y, rr);
  ctx.closePath();
}

/** Цвет #RRGGBB, смешанный с белым (k > 0) или чёрным (k < 0) на долю |k|. */
export function tint(hex: string, k: number): string {
  const n = Number.parseInt(hex.slice(1), 16);
  const target = k >= 0 ? 255 : 0;
  const a = Math.abs(k);
  const ch = (shift: number) => Math.round(((n >> shift) & 255) * (1 - a) + target * a);
  return `rgb(${ch(16)}, ${ch(8)}, ${ch(0)})`;
}

/** Цвет #RRGGBB с прозрачностью. */
export function withAlpha(hex: string, alpha: number): string {
  const n = Number.parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${alpha})`;
}
