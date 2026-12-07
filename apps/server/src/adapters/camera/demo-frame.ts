/**
 * Кадр демо-камеры: настоящее фото грузовика из библиотеки (Wikimedia Commons, свободные
 * лицензии), подобранное под тип машины. Выбор стабилен по номеру — одна и та же машина
 * всегда «попадает в кадр» одинаково, сколько бы раз ни подъезжала. Ночью (20:00–06:00 по
 * заводу) камера работает в ИК-режиме — клиент показывает кадр в ночной обработке.
 */
import type { VehicleType } from '@tz/shared';
import { frontPhotoFor, toLocalParts } from '@tz/shared';
import type { CameraFrame, PlateQuad } from '../types';
import type { CaptureLighting } from './ocr-noise';

/** С какого и до какого часа по заводу камера в ночном ИК-режиме. */
export const NIGHT_FROM_HOUR = 20;
export const NIGHT_TO_HOUR = 6;

/** Ночь по местному времени завода: [20:00; 06:00). */
export function isPlantNight(at: number, utcOffsetMin: number): boolean {
  const { hour } = toLocalParts(at, utcOffsetMin);
  return hour >= NIGHT_FROM_HOUR || hour < NIGHT_TO_HOUR;
}

export interface FramedVehicle {
  /** Настоящий номер машины (не прочитанный камерой: кадр снимает машину, а не результат OCR). */
  plate: string;
  vehicleType: VehicleType;
}

export function demoFrame(vehicle: FramedVehicle, at: number, utcOffsetMin: number): CameraFrame {
  return {
    kind: 'demo',
    photoId: frontPhotoFor(vehicle.vehicleType, vehicle.plate).id,
    night: isPlantNight(at, utcOffsetMin),
  };
}

/** Освещение кадра для модели распознавания: ночной ИК-режим демо-кадра — ночь. */
export function frameLighting(frame: CameraFrame): CaptureLighting {
  return frame.kind === 'demo' && frame.night ? 'night' : 'day';
}

/** Номер меньше 4×4 px (площадь, px²) — не номер, а шум детектора. */
const MIN_PLATE_AREA_PX2 = 16;
/** На сколько пикселей угол может выйти за край кадра (округление у камер). */
const FRAME_EDGE_SLACK_PX = 2;

type Point = readonly [number, number];

/**
 * Углы номера из вебхука камеры → [TL, TR, BR, BL] по часовой стрелке на экране (y вниз).
 * Камеры отдают углы в разном порядке (по кругу против часовой, «бантиком» TL, TR, BL, BR):
 * упорядочиваем по углу вокруг центра и начинаем с ближайшего к левому верхнему краю кадра.
 * null — не 4 конечные точки, четырёхугольник невыпуклый или вырожденный (меньше 16 px²),
 * или углы за пределами кадра (если размер кадра известен). Кадр при этом сохраняется — без
 * вырезки номера, а не с перевёрнутой или пустой.
 */
export function toPlateQuad(
  points: readonly (readonly [number, number])[] | undefined,
  frame: { width: number; height: number } | null = null,
): PlateQuad | null {
  if (points === undefined || points.length !== 4) return null;
  if (!points.every(([x, y]) => Number.isFinite(x) && Number.isFinite(y))) return null;
  if (frame !== null && frame.width > 0 && frame.height > 0 && !points.every((p) => insideFrame(p, frame))) return null;
  const cx = (points[0]![0] + points[1]![0] + points[2]![0] + points[3]![0]) / 4;
  const cy = (points[0]![1] + points[1]![1] + points[2]![1] + points[3]![1]) / 4;
  // По возрастанию угла atan2 при оси y вниз — обход по часовой стрелке на экране.
  const ring = [...points].sort((a, b) => Math.atan2(a[1] - cy, a[0] - cx) - Math.atan2(b[1] - cy, b[0] - cx));
  let start = 0;
  for (let i = 1; i < 4; i++) if (ring[i]![0] + ring[i]![1] < ring[start]![0] + ring[start]![1]) start = i;
  const [tl, tr, br, bl] = [0, 1, 2, 3].map((k) => ring[(start + k) % 4]!) as [Point, Point, Point, Point];
  const quad: PlateQuad = [
    [tl[0], tl[1]],
    [tr[0], tr[1]],
    [br[0], br[1]],
    [bl[0], bl[1]],
  ];
  return isConvexClockwise(quad) && shoelaceArea(quad) >= MIN_PLATE_AREA_PX2 ? quad : null;
}

function insideFrame([x, y]: Point, frame: { width: number; height: number }): boolean {
  const slack = FRAME_EDGE_SLACK_PX;
  return x >= -slack && y >= -slack && x <= frame.width + slack && y <= frame.height + slack;
}

/** Все повороты в одну сторону (по часовой на экране) — четырёхугольник выпуклый, без самопересечений. */
function isConvexClockwise(quad: PlateQuad): boolean {
  for (let i = 0; i < 4; i++) {
    const [ax, ay] = quad[i]!;
    const [bx, by] = quad[(i + 1) % 4]!;
    const [cx, cy] = quad[(i + 2) % 4]!;
    if ((bx - ax) * (cy - by) - (by - ay) * (cx - bx) <= 0) return false;
  }
  return true;
}

function shoelaceArea(quad: PlateQuad): number {
  let twice = 0;
  for (let i = 0; i < 4; i++) {
    const [x1, y1] = quad[i]!;
    const [x2, y2] = quad[(i + 1) % 4]!;
    twice += x1 * y2 - x2 * y1;
  }
  return Math.abs(twice) / 2;
}
