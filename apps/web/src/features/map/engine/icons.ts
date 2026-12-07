/**
 * Значки карты рисуются в canvas при первом обращении (событие styleimagemissing) —
 * без файлов спрайта и без сети:
 *
 *   veh-<lod>-<вид>-<цвет>  — грузовик сверху в настоящую величину (vehicles.ts);
 *   ring-<вид>-<тон>        — рамка состояния на земле вокруг машины; ring-<вид>-selected — выбранная;
 *   arrow-<тон>             — стрелка курса для мелкого масштаба (область, трасса);
 *   badge-<тон>             — значок «!» у машин, требующих внимания или действия (не поворачивается);
 *   cluster-<тон>-<радиус>  — кружок кластера машин на обзоре области (число — подписью того же символа);
 *   pin-supplier / pin-customer — точка отправления: карьер / завод-получатель;
 *   route-arrow             — шеврон направления на линии маршрута;
 *   plate-bg                — подложка номера (растягивается под текст, как настоящая табличка);
 *   camera                  — камера распознавания номеров на КПП;
 *   tex-*                   — текстуры покрытий (textures.ts).
 */
import { TRUCK_TONE_COLOR, TRUCK_TONES, type TruckTone } from '../trucks/style';
import { renderImage, roundedRect, type Draw, type IconImage } from './canvas';
import { STATE_COLORS } from './palette';
import { createTexture } from './textures';
import { createRingImage, createVehicleImage } from './vehicles';

export type { IconImage } from './canvas';

/** Цвет рамки выбранной машины — фирменный янтарный (как выделение маршрута). */
const SELECTION_COLOR = '#F2A900';

/** Стрелка курса 26×26 (вверх = север): заливка цветом состояния, белая обводка, тень. */
function drawArrow(color: string): Draw {
  return (ctx) => {
    ctx.save();
    ctx.shadowColor = 'rgba(0,0,0,0.45)';
    ctx.shadowBlur = 3;
    ctx.shadowOffsetY = 1;
    ctx.beginPath();
    ctx.moveTo(13, 2.5);
    ctx.lineTo(22, 22.5);
    ctx.lineTo(13, 17.8);
    ctx.lineTo(4, 22.5);
    ctx.closePath();
    ctx.lineJoin = 'round';
    ctx.lineWidth = 3.2;
    ctx.strokeStyle = '#ffffff';
    ctx.stroke();
    ctx.restore();
    ctx.fillStyle = color;
    ctx.fill();
  };
}

/** Радиусы кружка кластера, px: по числу машин внутри (layers/trucks.ts). */
export const CLUSTER_RADII = [13, 16, 20, 24] as const;

/** Кружок кластера: заливка цветом самого важного состояния внутри, белая обводка, лёгкая тень. */
function drawCluster(color: string, radius: number): Draw {
  const c = radius + 3;
  return (ctx) => {
    ctx.save();
    ctx.shadowColor = 'rgba(0,0,0,0.35)';
    ctx.shadowBlur = 3;
    ctx.shadowOffsetY = 1;
    ctx.beginPath();
    ctx.arc(c, c, radius, 0, Math.PI * 2);
    ctx.fillStyle = '#ffffff';
    ctx.fill();
    ctx.restore();
    ctx.beginPath();
    ctx.arc(c, c, radius - 2.5, 0, Math.PI * 2);
    ctx.fillStyle = color;
    ctx.fill();
  };
}

function createClusterImage(tone: string, radiusText: string): IconImage | null {
  const radius = Number(radiusText);
  if (!isTone(tone) || !(CLUSTER_RADII as readonly number[]).includes(radius)) return null;
  const size = (radius + 3) * 2;
  return renderImage(size, size, 2, drawCluster(TRUCK_TONE_COLOR[tone], radius));
}

/** Значок «!» 16×16. */
function drawBadge(color: string): Draw {
  return (ctx) => {
    ctx.beginPath();
    ctx.arc(8, 8, 7.4, 0, Math.PI * 2);
    ctx.fillStyle = '#ffffff';
    ctx.fill();
    ctx.beginPath();
    ctx.arc(8, 8, 6, 0, Math.PI * 2);
    ctx.fillStyle = color;
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    roundedRect(ctx, 7, 3.8, 2, 5.2, 1);
    ctx.fill();
    ctx.beginPath();
    ctx.arc(8, 11.1, 1.1, 0, Math.PI * 2);
    ctx.fill();
  };
}

/** Булавка 32×40 с пиктограммой: карьер (уступы и ковш) или завод (пилообразная крыша и труба). */
function drawPin(color: string, glyph: 'quarry' | 'factory'): Draw {
  return (ctx) => {
    ctx.save();
    ctx.shadowColor = 'rgba(0,0,0,0.4)';
    ctx.shadowBlur = 4;
    ctx.shadowOffsetY = 1.5;
    ctx.beginPath();
    ctx.arc(16, 15, 13, Math.PI * 0.82, Math.PI * 0.18);
    ctx.lineTo(16, 38);
    ctx.closePath();
    ctx.fillStyle = '#ffffff';
    ctx.fill();
    ctx.restore();
    ctx.beginPath();
    ctx.arc(16, 15, 11, 0, Math.PI * 2);
    ctx.fillStyle = color;
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    if (glyph === 'quarry') {
      // Уступы карьера
      ctx.beginPath();
      ctx.moveTo(8, 20);
      ctx.lineTo(10.5, 16.5);
      ctx.lineTo(13, 16.5);
      ctx.lineTo(15, 13);
      ctx.lineTo(17.5, 13);
      ctx.lineTo(19.5, 9.5);
      ctx.lineTo(24, 9.5);
      ctx.lineTo(24, 20);
      ctx.closePath();
      ctx.fill();
    } else {
      // Цех с пилообразной крышей и труба
      ctx.beginPath();
      ctx.moveTo(8, 21);
      ctx.lineTo(8, 14);
      ctx.lineTo(12, 11.5);
      ctx.lineTo(12, 14);
      ctx.lineTo(16, 11.5);
      ctx.lineTo(16, 14);
      ctx.lineTo(19, 12);
      ctx.lineTo(19, 7);
      ctx.lineTo(22, 7);
      ctx.lineTo(22, 21);
      ctx.closePath();
      ctx.fill();
    }
  };
}

/** Шеврон 12×12, смотрит вправо (вдоль линии). */
const drawRouteArrow: Draw = (ctx) => {
  ctx.beginPath();
  ctx.moveTo(3, 2);
  ctx.lineTo(9.5, 6);
  ctx.lineTo(3, 10);
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  ctx.lineWidth = 2.4;
  ctx.strokeStyle = '#ffffff';
  ctx.stroke();
};

/** Камера 18×18: корпус с объективом. */
const drawCamera: Draw = (ctx) => {
  ctx.fillStyle = '#ffffff';
  roundedRect(ctx, 0.5, 3, 17, 12, 3);
  ctx.fill();
  ctx.fillStyle = '#1b3553';
  roundedRect(ctx, 2, 4.5, 14, 9, 2);
  ctx.fill();
  ctx.beginPath();
  ctx.arc(9, 9, 3.2, 0, Math.PI * 2);
  ctx.fillStyle = '#ffffff';
  ctx.fill();
  ctx.beginPath();
  ctx.arc(9, 9, 1.8, 0, Math.PI * 2);
  ctx.fillStyle = '#1f5fae';
  ctx.fill();
};

const PLATE_W = 32;
const PLATE_H = 16;
const PLATE_RATIO = 2;

/** Подложка номера: белая табличка с тёмной рамкой и синей полосой слева (как казахстанский номер). */
function createPlateBackground(): IconImage | null {
  const image = renderImage(PLATE_W, PLATE_H, PLATE_RATIO, (ctx) => {
    roundedRect(ctx, 0.5, 0.5, PLATE_W - 1, PLATE_H - 1, 3);
    ctx.fillStyle = '#ffffff';
    ctx.fill();
    ctx.lineWidth = 1;
    ctx.strokeStyle = '#1B2430';
    ctx.stroke();
    ctx.fillStyle = '#1F5FAE';
    roundedRect(ctx, 1.5, 1.5, 3, PLATE_H - 3, 1.2);
    ctx.fill();
  });
  if (!image) return null;
  const r = PLATE_RATIO;
  return { ...image, stretchX: [[8 * r, 26 * r]], stretchY: [[5 * r, 11 * r]], content: [7 * r, 3 * r, 28 * r, 13 * r] };
}

function isTone(value: string): value is TruckTone {
  return (TRUCK_TONES as readonly string[]).includes(value);
}

/** Значок по имени или null, если имя не наше (тогда MapLibre сам сообщит о пропуске). */
export function createIcon(id: string): IconImage | null {
  if (id.startsWith('tex-')) return createTexture(id);
  const [kind, a = '', b = '', c = ''] = id.split('-');
  switch (kind) {
    case 'veh':
      return createVehicleImage(a, b, c);
    case 'ring':
      if (b === 'selected') return createRingImage(a, SELECTION_COLOR, true);
      return isTone(b) ? createRingImage(a, TRUCK_TONE_COLOR[b], false) : null;
    case 'arrow':
      return isTone(a) ? renderImage(26, 26, 2, drawArrow(TRUCK_TONE_COLOR[a])) : null;
    case 'badge':
      return isTone(a) ? renderImage(16, 16, 2, drawBadge(TRUCK_TONE_COLOR[a])) : null;
    case 'cluster':
      return createClusterImage(a, b);
    case 'pin':
      if (a === 'supplier') return renderImage(32, 40, 2, drawPin(STATE_COLORS.process, 'quarry'));
      if (a === 'customer') return renderImage(32, 40, 2, drawPin('#0E7490', 'factory'));
      return null;
    case 'route':
      return a === 'arrow' ? renderImage(12, 12, 2, drawRouteArrow) : null;
    case 'plate':
      return a === 'bg' ? createPlateBackground() : null;
    case 'camera':
      return renderImage(18, 18, 2, drawCamera);
    default:
      return null;
  }
}
