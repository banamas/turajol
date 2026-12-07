/**
 * Текстуры покрытий территории для fill-pattern и line-pattern: гравий, бетон, асфальт с разметкой,
 * рифлёная сталь весов, ж/д путь. Рисуются в canvas при первом обращении — без файлов и без сети,
 * генератор шума детерминированный (одинаковая картинка при каждом запуске).
 *
 * line-pattern MapLibre растягивает высоту картинки на ширину линии, а длину повторяет с тем же
 * соотношением сторон — поэтому разметка дороги (края, осевая) лежит в настоящих метрах.
 */
import { renderImage, type IconImage } from './canvas';

/** Генератор псевдослучайных чисел mulberry32: одинаковое зерно — одинаковая текстура. */
export function seededRandom(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

type Rgb = readonly [number, number, number];

function hexRgb(hex: string): Rgb {
  const n = Number.parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

/**
 * Залить холст цветом с шумом: мелкое «зерно» + крупные бесшовные пятна (сетка значений с повтором по краям).
 * Работает в физических пикселях, чтобы зерно было мелким и на проекторе.
 */
function noiseFill(ctx: CanvasRenderingContext2D, base: string, grain: number, blotch: number, seed: number): void {
  const { width, height } = ctx.canvas;
  const rnd = seededRandom(seed);
  const cells = 8;
  const grid = Array.from({ length: cells * cells }, () => rnd() - 0.5);
  const at = (x: number, y: number) => grid[((y + cells) % cells) * cells + ((x + cells) % cells)]!;
  const [r0, g0, b0] = hexRgb(base);
  const image = ctx.createImageData(width, height);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      // Плавные пятна: билинейная интерполяция по повторяющейся сетке.
      const gx = (x / width) * cells;
      const gy = (y / height) * cells;
      const ix = Math.floor(gx);
      const iy = Math.floor(gy);
      const fx = gx - ix;
      const fy = gy - iy;
      const smooth = at(ix, iy) * (1 - fx) * (1 - fy) + at(ix + 1, iy) * fx * (1 - fy) + at(ix, iy + 1) * (1 - fx) * fy + at(ix + 1, iy + 1) * fx * fy;
      const v = smooth * blotch + (rnd() - 0.5) * grain;
      const i = (y * width + x) * 4;
      image.data[i] = r0 + v;
      image.data[i + 1] = g0 + v;
      image.data[i + 2] = b0 + v * 0.92;
      image.data[i + 3] = 255;
    }
  }
  ctx.putImageData(image, 0, 0);
}

/** Камешки: светлые и тёмные точки (в CSS-пикселях текстуры). */
function speckles(ctx: CanvasRenderingContext2D, w: number, h: number, count: number, seed: number, colors: readonly string[]): void {
  const rnd = seededRandom(seed);
  for (let i = 0; i < count; i++) {
    ctx.fillStyle = colors[i % colors.length]!;
    const r = 0.25 + rnd() * 0.55;
    ctx.beginPath();
    ctx.arc(rnd() * w, rnd() * h, r, 0, Math.PI * 2);
    ctx.fill();
  }
}

/** Насыпное гравийное основание территории. */
const gravel = (base: string, seed: number) => (ctx: CanvasRenderingContext2D) => {
  noiseFill(ctx, base, 26, 22, seed);
  speckles(ctx, 64, 64, 220, seed + 1, ['rgba(255,255,255,0.35)', 'rgba(60,52,40,0.28)', 'rgba(255,250,235,0.25)']);
};

/** Бетонные плиты 6 × 6 м со швами и пятнами. */
const concrete = (ctx: CanvasRenderingContext2D) => {
  noiseFill(ctx, '#D2D0CA', 12, 16, 7);
  speckles(ctx, 128, 128, 90, 8, ['rgba(90,84,74,0.12)', 'rgba(255,255,255,0.18)']);
  ctx.strokeStyle = 'rgba(95, 90, 82, 0.35)';
  ctx.lineWidth = 0.6;
  for (const p of [0.3, 64.3]) {
    ctx.beginPath();
    ctx.moveTo(p, 0);
    ctx.lineTo(p, 128);
    ctx.moveTo(0, p);
    ctx.lineTo(128, p);
    ctx.stroke();
  }
};

/** Асфальт поперёк линии: высота 32 px = ширина дороги. */
function asphalt(ctx: CanvasRenderingContext2D, seed: number): void {
  noiseFill(ctx, '#56595E', 22, 10, seed);
}

/** Дорога 8–10 м: края сплошной белой, по оси прерывистая (штрих ~ ширины / 1,6). */
const road = (ctx: CanvasRenderingContext2D) => {
  asphalt(ctx, 11);
  ctx.fillStyle = 'rgba(244, 244, 240, 0.92)';
  ctx.fillRect(0, 1.4, 64, 1.1);
  ctx.fillRect(0, 29.5, 64, 1.1);
  ctx.fillRect(0, 15.45, 20, 1.1);
  ctx.fillStyle = 'rgba(140, 132, 118, 0.9)';
  ctx.fillRect(0, 0, 64, 0.9);
  ctx.fillRect(0, 31.1, 64, 0.9);
};

/** Полоса КПП 3,5 м: сплошные края. */
const lane = (ctx: CanvasRenderingContext2D) => {
  asphalt(ctx, 12);
  ctx.fillStyle = 'rgba(246, 246, 242, 0.95)';
  ctx.fillRect(0, 1, 32, 1.6);
  ctx.fillRect(0, 29.4, 32, 1.6);
};

/** Рифлёный стальной настил платформы весов. */
const steel = (ctx: CanvasRenderingContext2D) => {
  noiseFill(ctx, '#8E959C', 8, 6, 21);
  for (let y = 0; y < 16; y += 4) {
    for (let x = (y / 4) % 2 === 0 ? 0 : 2; x < 16; x += 4) {
      ctx.strokeStyle = 'rgba(255,255,255,0.55)';
      ctx.lineWidth = 0.6;
      ctx.beginPath();
      ctx.moveTo(x + 0.4, y + 2.4);
      ctx.lineTo(x + 1.8, y + 1);
      ctx.stroke();
      ctx.strokeStyle = 'rgba(40,44,50,0.45)';
      ctx.beginPath();
      ctx.moveTo(x + 0.8, y + 2.8);
      ctx.lineTo(x + 2.2, y + 1.4);
      ctx.stroke();
    }
  }
};

/** Ж/д путь поперёк линии (высота = 3,6 м): щебень, шпалы, два рельса. */
const rail = (ctx: CanvasRenderingContext2D) => {
  noiseFill(ctx, '#8A8277', 30, 8, 31);
  ctx.fillStyle = '#5B4F43';
  for (const x of [1, 9]) ctx.fillRect(x, 5, 3.4, 22);
  ctx.fillStyle = '#C4C8CC';
  ctx.fillRect(0, 9.4, 16, 1.4);
  ctx.fillRect(0, 21.2, 16, 1.4);
  ctx.fillStyle = 'rgba(30,30,30,0.35)';
  ctx.fillRect(0, 10.8, 16, 0.5);
  ctx.fillRect(0, 22.6, 16, 0.5);
};

/** Площадка проверки: бетон с янтарной диагональной штриховкой. */
const hold = (ctx: CanvasRenderingContext2D) => {
  noiseFill(ctx, '#C9C6BF', 12, 10, 41);
  ctx.strokeStyle = 'rgba(242, 169, 0, 0.55)';
  ctx.lineWidth = 3;
  for (let k = -32; k <= 64; k += 16) {
    ctx.beginPath();
    ctx.moveTo(k, 32);
    ctx.lineTo(k + 32, 0);
    ctx.stroke();
  }
};

interface TextureSpec {
  readonly width: number;
  readonly height: number;
  readonly draw: (ctx: CanvasRenderingContext2D) => void;
}

const TEXTURES: Readonly<Record<string, TextureSpec>> = {
  'tex-gravel': { width: 64, height: 64, draw: gravel('#ACA493', 1) },
  'tex-parking': { width: 64, height: 64, draw: gravel('#A39D91', 3) },
  'tex-concrete': { width: 128, height: 128, draw: concrete },
  'tex-road': { width: 64, height: 32, draw: road },
  'tex-lane': { width: 32, height: 32, draw: lane },
  'tex-asphalt': { width: 32, height: 32, draw: (ctx) => asphalt(ctx, 13) },
  'tex-steel': { width: 16, height: 16, draw: steel },
  'tex-rail': { width: 16, height: 32, draw: rail },
  'tex-hold': { width: 32, height: 32, draw: hold },
};

export const TEXTURE_IDS = Object.keys(TEXTURES);

/** Текстура по имени или null, если имя не текстура. */
export function createTexture(id: string): IconImage | null {
  const spec = TEXTURES[id];
  if (!spec) return null;
  return renderImage(spec.width, spec.height, 2, spec.draw);
}
