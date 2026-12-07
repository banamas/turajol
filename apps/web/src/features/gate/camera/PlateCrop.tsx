/**
 * Вырезка номера с кадра, выпрямленная по разметке (как «Plate picture» в ANPR-программах):
 * весь слой кадра переносится обратной гомографией так, что четырёхугольник номера становится
 * прямоугольником 520×112 с полями. Это тот же кадр, что в основном окне, — с той же резкостью,
 * зерном и ночным видом, а не отдельно нарисованная табличка.
 */
import { useRef } from 'react';
import { cn } from '@/ui';
import { PLATE_HEIGHT_MM, PLATE_WIDTH_MM } from '../plateGeometry';
import { FrameStage } from './CameraFrame';
import type { FrameSource } from './frameSource';
import { useSettledFrame } from './framePreload';
import {
  invert,
  mapQuad,
  multiply,
  quadBounds,
  rectToQuad,
  scaling,
  toCssMatrix3d,
  translation,
  type Bounds,
  type Mat3,
  type Quad,
} from './homography';
import { useElementWidth } from './useElementWidth';

/** Поля вокруг таблички в вырезке, мм натуры: видно кромку бампера и крепление. */
const MARGIN_X = 46;
const MARGIN_Y = 30;
const CROP_W = PLATE_WIDTH_MM + MARGIN_X * 2;
const CROP_H = PLATE_HEIGHT_MM + MARGIN_Y * 2;
export const PLATE_CROP_ASPECT = CROP_W / CROP_H;

/** Участок фото, который попадает в вырезку (с запасом в 2 px, в пределах фото). */
function cropRegion(source: FrameSource, toImage: Mat3): Bounds {
  const corners: Quad = [
    [-MARGIN_X, -MARGIN_Y],
    [PLATE_WIDTH_MM + MARGIN_X, -MARGIN_Y],
    [PLATE_WIDTH_MM + MARGIN_X, PLATE_HEIGHT_MM + MARGIN_Y],
    [-MARGIN_X, PLATE_HEIGHT_MM + MARGIN_Y],
  ];
  const b = quadBounds(mapQuad(toImage, corners));
  const x = Math.max(0, Math.floor(b.x) - 2);
  const y = Math.max(0, Math.floor(b.y) - 2);
  return {
    x,
    y,
    width: Math.min(source.width, Math.ceil(b.x + b.width) + 2) - x,
    height: Math.min(source.height, Math.ceil(b.y + b.height) + 2) - y,
  };
}

export interface PlateCropProps {
  source: FrameSource;
  label: string;
  className?: string;
}

export function PlateCrop({ source: nextSource, label, className }: PlateCropProps) {
  const ref = useRef<HTMLDivElement>(null);
  // Как и основное окно: вырезка нового номера — когда фото готово, до того прежняя.
  const source = useSettledFrame(nextSource, nextSource.src);
  const width = useElementWidth(ref);
  const quad = source.quad;
  const toImage = quad ? rectToQuad(PLATE_WIDTH_MM, PLATE_HEIGHT_MM, quad) : null;
  const toPlate = toImage ? invert(toImage) : null;
  let transform: string | null = null;
  let region: Bounds | null = null;
  if (toImage && toPlate && width > 0) {
    region = cropRegion(source, toImage);
    // Слой (пиксели участка) → фото → миллиметры таблички → поля → пиксели вырезки.
    const toCrop = multiply(
      scaling(width / CROP_W),
      multiply(translation(MARGIN_X, MARGIN_Y), multiply(toPlate, translation(region.x, region.y))),
    );
    transform = toCssMatrix3d(toCrop);
  }
  return (
    <div
      ref={ref}
      role="img"
      aria-label={label}
      className={cn('relative w-full overflow-hidden bg-[#050607]', className)}
      style={{ aspectRatio: `${CROP_W} / ${CROP_H}` }}
    >
      {region && transform && <FrameStage source={source} region={region} transform={transform} />}
    </div>
  );
}
