/**
 * Подгонка яркости и оттенка накладываемого номера под фото.
 * На фото исходный номер размыт — но его средний цвет честно говорит, как освещена табличка:
 * на солнце она почти белая, в тени — серая, под вечерним светом — тёплая. Белое поле нашего
 * номера переводим в этот цвет, чёрные символы — в самые тёмные тона вокруг (бампер, решётка),
 * иначе номер выглядит наклеенным поверх фото.
 */

/** Цвет sRGB, каналы 0..1. */
export type Rgb = readonly [number, number, number];

export interface PlateTone {
  /** Во что превращается белое поле таблички. */
  white: Rgb;
  /** Во что превращаются чёрные символы и рамка. */
  black: Rgb;
}

/** Пока фото не измерено (или измерить нельзя): дневной свет, чуть серее чистого белого. */
export const DEFAULT_TONE: PlateTone = { white: [0.86, 0.86, 0.85], black: [0.07, 0.07, 0.08] };

/**
 * Ночь, ИК-подсветка: световозвращающая плёнка номера отражает ИК-прожектор камеры обратно,
 * поэтому номер — самое яркое место кадра, а символы почти чёрные.
 */
export const NIGHT_TONE: PlateTone = { white: [0.97, 0.97, 0.97], black: [0.05, 0.05, 0.05] };

/** Размытый номер темнее настоящего белого поля: в среднем примешаны символы (~30 % площади). */
const BLUR_COMPENSATION = 1.12;
const MAX_WHITE = 0.97;
const MIN_BLACK = 0.035;
/** Символы не светлее этой доли белого поля, иначе номер теряет контраст. */
const MAX_BLACK_SHARE = 0.3;

export interface PixelRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

function luminance(r: number, g: number, b: number): number {
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function percentile(sorted: readonly number[], p: number): number {
  if (sorted.length === 0) return 0;
  const index = Math.min(sorted.length - 1, Math.max(0, Math.round((sorted.length - 1) * p)));
  return sorted[index]!;
}

function clamp01(v: number): number {
  return Math.min(1, Math.max(0, v));
}

/**
 * Тон номера по пикселям участка фото (RGBA, построчно) размером width×height.
 * inner — где внутри участка лежит исходный (размытый) номер; остальное — его окрестность.
 */
export function plateToneFromPixels(
  data: ArrayLike<number>,
  width: number,
  height: number,
  inner: PixelRect,
): PlateTone {
  const innerLum: number[] = [];
  const innerRgb: Array<[number, number, number, number]> = [];
  const allLum: number[] = [];
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const o = (y * width + x) * 4;
      const r = (data[o] ?? 0) / 255;
      const g = (data[o + 1] ?? 0) / 255;
      const b = (data[o + 2] ?? 0) / 255;
      const lum = luminance(r, g, b);
      allLum.push(lum);
      const inside =
        x >= inner.x && x < inner.x + inner.width && y >= inner.y && y < inner.y + inner.height;
      if (inside) {
        innerLum.push(lum);
        innerRgb.push([r, g, b, lum]);
      }
    }
  }
  if (innerLum.length === 0) return DEFAULT_TONE;
  innerLum.sort((a, b) => a - b);
  allLum.sort((a, b) => a - b);

  // Оттенок света — по светлой части номера (верхняя четверть по яркости).
  const bright = percentile(innerLum, 0.75);
  const light = innerRgb.filter((p) => p[3] >= bright);
  const avg = [0, 1, 2].map((c) => light.reduce((s, p) => s + p[c]!, 0) / light.length) as [
    number,
    number,
    number,
  ];
  const avgLum = Math.max(1e-3, luminance(...avg));

  const whiteLum = Math.min(MAX_WHITE, percentile(innerLum, 0.9) * BLUR_COMPENSATION);
  const white = avg.map((c) => clamp01((c / avgLum) * whiteLum)) as unknown as Rgb;
  const blackLum = Math.min(
    Math.max(percentile(allLum, 0.05) * 0.9, MIN_BLACK),
    whiteLum * MAX_BLACK_SHARE,
  );
  const black = white.map((c) => clamp01((c / Math.max(whiteLum, 1e-3)) * blackLum)) as unknown as Rgb;
  return { white, black };
}
