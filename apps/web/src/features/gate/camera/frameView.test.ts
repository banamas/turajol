import { CAMERA_PHOTOS } from '@tz/shared';
import { describe, expect, it } from 'vitest';
import { frameViewport } from './frameView';
import { asQuad, quadBounds, type Quad } from './homography';
import { DEFAULT_TONE, plateToneFromPixels } from './plateTone';

const KAMAZ: Quad = [
  [799, 631],
  [930, 633],
  [929, 666],
  [799, 664],
];

describe('frameViewport', () => {
  it('кадр 16:9 целиком внутри фото и номер — ниже середины кадра', () => {
    const view = frameViewport({ width: 1280, height: 873 }, KAMAZ);
    expect(view.width / view.height).toBeCloseTo(16 / 9, 6);
    expect(view.x).toBeGreaterThanOrEqual(0);
    expect(view.y).toBeGreaterThanOrEqual(0);
    expect(view.x + view.width).toBeLessThanOrEqual(1280 + 1e-9);
    expect(view.y + view.height).toBeLessThanOrEqual(873 + 1e-9);
    const plateY = (648 - view.y) / view.height;
    expect(plateY).toBeGreaterThan(0.5);
  });

  it('мелкий номер приближает, но не сильнее minCropShare', () => {
    const small: Quad = [
      [600, 400],
      [640, 400],
      [640, 410],
      [600, 410],
    ];
    const view = frameViewport({ width: 1280, height: 853 }, small);
    expect(view.width).toBeCloseTo(1280 * 0.55, 6);
    const none = frameViewport({ width: 1280, height: 853 }, small, { minPlateShare: 0 });
    expect(none.width).toBe(1280);
  });

  it('вертикальное фото: кадр по ширине фото, у нижнего края с номером', () => {
    const view = frameViewport(
      { width: 1280, height: 1462 },
      [
        [508, 1289],
        [722, 1289],
        [722, 1336],
        [508, 1336],
      ],
    );
    expect(view.width).toBe(1280);
    expect(view.y + view.height).toBeCloseTo(1462, 6);
  });

  it('без разметки — центр фото', () => {
    const view = frameViewport({ width: 1600, height: 900 }, null);
    expect(view).toEqual({ x: 0, y: 0, width: 1600, height: 900 });
  });

  it('у каждого фото библиотеки с номером номер виден в кадре целиком', () => {
    for (const photo of CAMERA_PHOTOS) {
      const quad = asQuad(photo.plateQuad);
      if (!quad) continue;
      const view = frameViewport(photo, quad);
      const plate = quadBounds(quad);
      expect(plate.x).toBeGreaterThanOrEqual(view.x);
      expect(plate.y).toBeGreaterThanOrEqual(view.y);
      expect(plate.x + plate.width).toBeLessThanOrEqual(view.x + view.width);
      expect(plate.y + plate.height).toBeLessThanOrEqual(view.y + view.height);
    }
  });
});

/** Участок w×h, залитый цветом outer, с прямоугольником inner цвета plate. */
function region(
  w: number,
  h: number,
  outer: readonly [number, number, number],
  plate: readonly [number, number, number],
  inner: { x: number; y: number; width: number; height: number },
): Uint8ClampedArray {
  const data = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const inside = x >= inner.x && x < inner.x + inner.width && y >= inner.y && y < inner.y + inner.height;
      const c = inside ? plate : outer;
      data.set([c[0], c[1], c[2], 255], (y * w + x) * 4);
    }
  }
  return data;
}

describe('plateToneFromPixels', () => {
  const inner = { x: 5, y: 5, width: 20, height: 6 };

  it('освещённый номер у тёмного бампера: светлое поле и тёмные символы', () => {
    const tone = plateToneFromPixels(region(30, 16, [25, 25, 25], [200, 200, 200], inner), 30, 16, inner);
    expect(tone.white[0]).toBeGreaterThan(0.8);
    expect(tone.white[0]).toBeLessThanOrEqual(0.97);
    expect(tone.black[0]).toBeLessThan(0.15);
    expect(tone.black[0]).toBeGreaterThanOrEqual(0.03);
  });

  it('тёплый свет — белое поле с тёплым оттенком', () => {
    const tone = plateToneFromPixels(region(30, 16, [30, 25, 20], [210, 190, 160], inner), 30, 16, inner);
    expect(tone.white[0]).toBeGreaterThan(tone.white[2]);
  });

  it('символы не светлее трети белого, даже если вокруг всё светлое', () => {
    const tone = plateToneFromPixels(region(30, 16, [180, 180, 180], [190, 190, 190], inner), 30, 16, inner);
    expect(tone.black[1]).toBeLessThanOrEqual(tone.white[1] * 0.3 + 1e-9);
  });

  it('номер вне участка — тон по умолчанию', () => {
    const tone = plateToneFromPixels(new Uint8ClampedArray(16), 2, 2, { x: 10, y: 10, width: 2, height: 2 });
    expect(tone).toEqual(DEFAULT_TONE);
  });
});
