/**
 * Какую часть фото показывает «камера». Фото из библиотеки разного формата (есть и вертикальные),
 * а кадр видеонаблюдения — 16:9. ANPR-камеру ставят так, чтобы номер был по центру и ниже середины,
 * поэтому кадр строим вокруг номера; если номер на фото мелкий — приближаем (цифровой зум),
 * но не сильнее, чем позволяет разрешение фото.
 */
import { quadBounds, type Bounds, type Quad } from './homography';

export const CCTV_ASPECT = 16 / 9;

export interface ViewOptions {
  aspect?: number;
  /** Где в кадре должен оказаться центр номера (доли ширины и высоты). */
  target?: { x: number; y: number };
  /** Номер уже́ этой доли ширины кадра — приближаем. 0 — не приближать (обзорная камера). */
  minPlateShare?: number;
  /** Сильнее этого не приближаем: доля ширины фото, которую кадр показывает всегда. */
  minCropShare?: number;
}

const DEFAULTS: Required<ViewOptions> = {
  aspect: CCTV_ASPECT,
  target: { x: 0.5, y: 0.68 },
  minPlateShare: 0.1,
  minCropShare: 0.55,
};

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), Math.max(min, max));
}

/** Прямоугольник фото (в его пикселях), который показываем в кадре заданного формата. */
export function frameViewport(
  image: { width: number; height: number },
  quad: Quad | null,
  options: ViewOptions = {},
): Bounds {
  const { aspect, target, minPlateShare, minCropShare } = { ...DEFAULTS, ...options };
  let width = Math.min(image.width, image.height * aspect);
  if (quad && minPlateShare > 0) {
    const plateWidth = quadBounds(quad).width;
    const zoomed = plateWidth / minPlateShare;
    if (zoomed < width) width = Math.max(zoomed, width * minCropShare);
  }
  const height = width / aspect;
  if (!quad) {
    return { x: (image.width - width) / 2, y: (image.height - height) / 2, width, height };
  }
  const plate = quadBounds(quad);
  const cx = plate.x + plate.width / 2;
  const cy = plate.y + plate.height / 2;
  return {
    x: clamp(cx - width * target.x, 0, image.width - width),
    y: clamp(cy - height * target.y, 0, image.height - height),
    width,
    height,
  };
}
