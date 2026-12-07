/**
 * Грузовики сверху в настоящую величину: самосвал, тягач с полуприцепом-самосвалом, цементовоз,
 * тягач с бортовой площадкой (мешки на поддонах), тентованный грузовик. Кабина смотрит вверх (на север),
 * поворот по курсу делает MapLibre. Сама машина окрашена «как в жизни» (цвет кабины — по номеру),
 * состояние рейса показывает цветная рамка на земле вокруг машины (ring-*), а не перекраска грузовика.
 *
 * Картинки рисуются в метрах: texelsPerM текселей на метр. Две детализации (lo / hi) — чтобы машина
 * не «рябила» мелко и не размывалась крупно; размер на экране задаёт выражение icon-size (см. layers/trucks.ts).
 */
import type { VehicleType } from '@tz/shared';
import { renderImage, roundedRect, tint, withAlpha, type IconImage } from './canvas';

export const VEHICLE_KINDS = ['dump', 'tipper', 'tanker', 'flatbed', 'covered'] as const;
export type VehicleKind = (typeof VEHICLE_KINDS)[number];

export const VEHICLE_KIND: Readonly<Record<VehicleType, VehicleKind>> = {
  dump_truck: 'dump',
  tipper_trailer: 'tipper',
  cement_tanker: 'tanker',
  flatbed: 'flatbed',
  grain_truck: 'covered',
};

/** Габаритная длина, м (самосвал 6×4 — 9,6 м; автопоезд с полуприцепом — 16,3–16,5 м). */
export const VEHICLE_LENGTH_M: Readonly<Record<VehicleKind, number>> = { dump: 9.6, tipper: 16.5, tanker: 16.3, flatbed: 16.5, covered: 11.8 };
const WIDTH_M = 2.55;
/** Ширина картинки: машина + зеркала + тень. */
const SPRITE_WIDTH_M = 3.6;
const PAD_M = 0.5;
/** Рамка состояния: отступ от габарита, м. */
const RING_MARGIN_M = 1.1;

/** Цвета кабин парка (белый, оранжевый, красный, синий) — выбираются по номеру машины. */
export const CAB_COLORS = ['#EEF0F0', '#DD7A2C', '#B9352C', '#2E5E99'] as const;
export const CAB_VARIANTS = CAB_COLORS.length;

/** Детализации картинки: тексели на метр и плотность (тексели на CSS-пиксель при icon-size = 1). */
export const VEHICLE_LODS = { lo: { texelsPerM: 5, pixelRatio: 1 }, hi: { texelsPerM: 16, pixelRatio: 2 } } as const;
export type VehicleLod = keyof typeof VEHICLE_LODS;
/** CSS-пикселей на метр у картинки рамки при icon-size = 1. */
export const RING_PX_PER_M = 6;

/** Вариант цвета кабины по номеру: одна машина всегда одного цвета. */
export function cabVariant(plate: string): number {
  let h = 0;
  for (let i = 0; i < plate.length; i++) h = (h * 31 + plate.charCodeAt(i)) >>> 0;
  return h % CAB_VARIANTS;
}

type Ctx = CanvasRenderingContext2D;
const HALF = WIDTH_M / 2;

/** Колесо (одинарное или сдвоенное) с двух сторон оси y. */
function axle(ctx: Ctx, y: number, dual: boolean): void {
  const w = dual ? 0.62 : 0.36;
  ctx.fillStyle = '#17191C';
  for (const side of [-1, 1]) {
    const x = side < 0 ? -HALF - 0.06 : HALF + 0.06 - w;
    roundedRect(ctx, x, y - 0.5, w, 1.0, 0.12);
    ctx.fill();
  }
}

/** Рама между кабиной и кузовом. */
function chassis(ctx: Ctx, y0: number, y1: number): void {
  ctx.fillStyle = '#2A2D31';
  ctx.fillRect(-0.48, y0, 0.96, y1 - y0);
  ctx.fillStyle = '#3B3F44';
  ctx.fillRect(-0.95, y0 + 0.4, 0.3, Math.max(0, y1 - y0 - 0.8));
  ctx.fillRect(0.65, y0 + 0.4, 0.3, Math.max(0, y1 - y0 - 0.8));
}

/** Кабина: крыша с изгибом (градиент), лобовое стекло, зеркала, обтекатель у тягачей. */
function cab(ctx: Ctx, y0: number, length: number, color: string, deflector: boolean): void {
  // Зеркала
  ctx.fillStyle = '#1E2227';
  ctx.fillRect(-HALF - 0.32, y0 + 0.35, 0.3, 0.2);
  ctx.fillRect(HALF + 0.02, y0 + 0.35, 0.3, 0.2);
  const roof = ctx.createLinearGradient(-HALF, 0, HALF, 0);
  roof.addColorStop(0, tint(color, -0.22));
  roof.addColorStop(0.18, color);
  roof.addColorStop(0.5, tint(color, 0.22));
  roof.addColorStop(0.82, color);
  roof.addColorStop(1, tint(color, -0.25));
  ctx.fillStyle = roof;
  roundedRect(ctx, -HALF, y0, WIDTH_M, length, 0.38);
  ctx.fill();
  // Лобовое стекло — тёмная полоса спереди.
  ctx.fillStyle = '#26303B';
  roundedRect(ctx, -HALF + 0.12, y0 + 0.06, WIDTH_M - 0.24, 0.3, 0.12);
  ctx.fill();
  if (deflector) {
    ctx.fillStyle = withAlpha('#FFFFFF', 0.22);
    roundedRect(ctx, -0.95, y0 + 0.7, 1.9, length - 1.0, 0.45);
    ctx.fill();
  }
  // Люк на крыше
  ctx.fillStyle = withAlpha('#000000', 0.18);
  ctx.fillRect(-0.32, y0 + length * 0.45, 0.64, 0.5);
  ctx.strokeStyle = withAlpha('#000000', 0.45);
  ctx.lineWidth = 0.06;
  roundedRect(ctx, -HALF, y0, WIDTH_M, length, 0.38);
  ctx.stroke();
}

/** Открытый кузов самосвала: борта, днище, поперечные рёбра; спереди — козырёк над кабиной. */
function tipperBody(ctx: Ctx, y0: number, y1: number, color: string): void {
  ctx.fillStyle = color;
  roundedRect(ctx, -HALF, y0, WIDTH_M, y1 - y0, 0.12);
  ctx.fill();
  const floor = ctx.createLinearGradient(0, y0, 0, y1);
  floor.addColorStop(0, tint(color, -0.45));
  floor.addColorStop(1, tint(color, -0.3));
  ctx.fillStyle = floor;
  ctx.fillRect(-HALF + 0.16, y0 + 0.2, WIDTH_M - 0.32, y1 - y0 - 0.34);
  ctx.strokeStyle = withAlpha('#000000', 0.25);
  ctx.lineWidth = 0.07;
  for (let y = y0 + 1.1; y < y1 - 0.4; y += 1.0) {
    ctx.beginPath();
    ctx.moveTo(-HALF + 0.16, y);
    ctx.lineTo(HALF - 0.16, y);
    ctx.stroke();
  }
  ctx.strokeStyle = withAlpha('#000000', 0.5);
  ctx.lineWidth = 0.06;
  roundedRect(ctx, -HALF, y0, WIDTH_M, y1 - y0, 0.12);
  ctx.stroke();
}

/** Цистерна-цементовоз: «капсула» с бликом, мостик по оси, три люка. */
function tank(ctx: Ctx, y0: number, y1: number): void {
  const body = ctx.createLinearGradient(-HALF, 0, HALF, 0);
  body.addColorStop(0, '#8E959C');
  body.addColorStop(0.35, '#DCE0E4');
  body.addColorStop(0.5, '#F4F6F7');
  body.addColorStop(0.7, '#CDD2D7');
  body.addColorStop(1, '#858C93');
  ctx.fillStyle = body;
  roundedRect(ctx, -HALF + 0.05, y0, WIDTH_M - 0.1, y1 - y0, 1.1);
  ctx.fill();
  ctx.fillStyle = withAlpha('#3A4048', 0.55);
  ctx.fillRect(-0.18, y0 + 1.0, 0.36, y1 - y0 - 2.0);
  for (const k of [0.25, 0.5, 0.75]) {
    const y = y0 + (y1 - y0) * k;
    ctx.fillStyle = '#B9BFC5';
    ctx.beginPath();
    ctx.arc(0, y, 0.34, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#4A5058';
    ctx.lineWidth = 0.07;
    ctx.stroke();
  }
  ctx.strokeStyle = withAlpha('#000000', 0.45);
  ctx.lineWidth = 0.06;
  roundedRect(ctx, -HALF + 0.05, y0, WIDTH_M - 0.1, y1 - y0, 1.1);
  ctx.stroke();
}

/** Бортовая площадка с мешками цемента на поддонах. */
function flatbedDeck(ctx: Ctx, y0: number, y1: number): void {
  ctx.fillStyle = '#3A3E44';
  ctx.fillRect(-HALF, y0, WIDTH_M, y1 - y0);
  const rows = Math.floor((y1 - y0 - 0.4) / 1.3);
  for (let r = 0; r < rows; r++) {
    for (const x of [-1.18, 0.04]) {
      const y = y0 + 0.25 + r * 1.3;
      ctx.fillStyle = '#D6C9AC';
      ctx.fillRect(x, y, 1.14, 1.2);
      ctx.strokeStyle = withAlpha('#7A6B52', 0.7);
      ctx.lineWidth = 0.05;
      for (let k = 1; k < 3; k++) {
        ctx.beginPath();
        ctx.moveTo(x, y + k * 0.4);
        ctx.lineTo(x + 1.14, y + k * 0.4);
        ctx.stroke();
      }
    }
    // Стяжной ремень
    ctx.fillStyle = '#E3A21A';
    ctx.fillRect(-HALF, y0 + 0.25 + r * 1.3 + 0.55, WIDTH_M, 0.08);
  }
}

/** Тент: ткань с поперечными дугами. */
function tarp(ctx: Ctx, y0: number, y1: number): void {
  const cloth = ctx.createLinearGradient(-HALF, 0, HALF, 0);
  cloth.addColorStop(0, '#2F5A41');
  cloth.addColorStop(0.5, '#4C7D5F');
  cloth.addColorStop(1, '#2C553D');
  ctx.fillStyle = cloth;
  roundedRect(ctx, -HALF, y0, WIDTH_M, y1 - y0, 0.15);
  ctx.fill();
  ctx.strokeStyle = withAlpha('#000000', 0.25);
  ctx.lineWidth = 0.08;
  for (let y = y0 + 0.8; y < y1 - 0.3; y += 0.9) {
    ctx.beginPath();
    ctx.moveTo(-HALF, y);
    ctx.lineTo(HALF, y);
    ctx.stroke();
  }
}

/** Мягкая тень под машиной (сдвиг к северо-востоку, как от солнца на юго-западе). */
function shadow(ctx: Ctx, length: number): void {
  ctx.save();
  ctx.fillStyle = 'rgba(0, 0, 0, 0.32)';
  ctx.shadowColor = 'rgba(0, 0, 0, 0.45)';
  ctx.shadowBlur = 0.6;
  roundedRect(ctx, -HALF + 0.15, 0.25, WIDTH_M, length, 0.4);
  ctx.fill();
  ctx.restore();
}

function drawVehicle(ctx: Ctx, kind: VehicleKind, color: string): void {
  const L = VEHICLE_LENGTH_M[kind];
  shadow(ctx, L);
  switch (kind) {
    case 'dump': {
      axle(ctx, 1.35, false);
      axle(ctx, L - 2.3, true);
      axle(ctx, L - 0.95, true);
      chassis(ctx, 2.2, L - 0.3);
      cab(ctx, 0, 2.25, color, false);
      tipperBody(ctx, 2.75, L - 0.15, tint(color, -0.08));
      // Козырёк кузова над кабиной
      ctx.fillStyle = tint(color, -0.2);
      ctx.fillRect(-HALF + 0.25, 2.25, WIDTH_M - 0.5, 0.55);
      return;
    }
    case 'covered': {
      axle(ctx, 1.35, false);
      axle(ctx, L - 2.1, true);
      axle(ctx, L - 0.95, true);
      chassis(ctx, 2.2, L - 0.3);
      cab(ctx, 0, 2.3, color, true);
      tarp(ctx, 2.6, L - 0.1);
      return;
    }
    default: {
      // Тягач с полуприцепом: седло у задних осей тягача, полуприцеп начинается над ним.
      axle(ctx, 1.35, false);
      axle(ctx, 4.05, true);
      axle(ctx, 5.35, true);
      for (const k of [3.4, 2.1, 0.8]) axle(ctx, L - k, true);
      chassis(ctx, 2.2, 6.0);
      cab(ctx, 0, 2.4, color, true);
      const start = 3.3;
      if (kind === 'tanker') tank(ctx, start, L - 0.1);
      else if (kind === 'flatbed') flatbedDeck(ctx, start, L - 0.1);
      else tipperBody(ctx, start, L - 0.1, '#8A8F95');
    }
  }
}

function isKind(value: string): value is VehicleKind {
  return (VEHICLE_KINDS as readonly string[]).includes(value);
}

/** Картинка машины «veh-<lod>-<kind>-<вариант цвета>». */
export function createVehicleImage(lod: string, kind: string, variant: string): IconImage | null {
  if (lod !== 'lo' && lod !== 'hi') return null;
  if (!isKind(kind)) return null;
  const color = CAB_COLORS[Number(variant)];
  if (!color) return null;
  const { texelsPerM, pixelRatio } = VEHICLE_LODS[lod];
  const scale = texelsPerM / pixelRatio;
  const L = VEHICLE_LENGTH_M[kind];
  return renderImage(SPRITE_WIDTH_M * scale, (L + 2 * PAD_M) * scale, pixelRatio, (ctx) => {
    ctx.scale(scale, scale);
    ctx.translate(SPRITE_WIDTH_M / 2, PAD_M);
    drawVehicle(ctx, kind, color);
  });
}

/**
 * Рамка состояния на земле вокруг машины «ring-<kind>-<цвет>»: полупрозрачная заливка и обводка цвета
 * состояния, по краю — тонкая белая линия, чтобы рамку было видно и на тёмном снимке, и на светлом бетоне.
 */
export function createRingImage(kind: string, color: string, selected: boolean): IconImage | null {
  if (!isKind(kind)) return null;
  const L = VEHICLE_LENGTH_M[kind];
  const margin = selected ? RING_MARGIN_M + 0.6 : RING_MARGIN_M;
  const w = WIDTH_M + 2 * margin;
  const h = L + 2 * margin;
  const s = RING_PX_PER_M;
  const stroke = selected ? 0.8 : 0.55;
  return renderImage(w * s + 2, h * s + 2, 1, (ctx) => {
    ctx.translate(1, 1);
    ctx.scale(s, s);
    roundedRect(ctx, stroke / 2, stroke / 2, w - stroke, h - stroke, 1.3);
    ctx.fillStyle = withAlpha(color, selected ? 0.3 : 0.24);
    ctx.fill();
    ctx.lineWidth = stroke + 0.3;
    ctx.strokeStyle = 'rgba(255,255,255,0.9)';
    ctx.stroke();
    ctx.lineWidth = stroke;
    ctx.strokeStyle = color;
    ctx.stroke();
  });
}
