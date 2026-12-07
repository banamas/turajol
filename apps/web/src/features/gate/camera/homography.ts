/**
 * Проективное преобразование плоскости (гомография) по четырём точкам.
 *
 * Зачем: госномер на кадре камеры лежит в перспективе — прямоугольник 520×112 мм виден как
 * произвольный четырёхугольник (углы TL, TR, BR, BL). Чтобы наложить номер визита на фото
 * без «наклейки», нужен ровно тот же перспективный перенос, что сделала оптика камеры.
 * CSS умеет его через matrix3d: однородная координата w даёт деление на (g·x + h·y + 1).
 *
 * Матрица 3×3 хранится по строкам: [a, b, c, d, e, f, g, h, i]
 *   x' = (a·x + b·y + c) / (g·x + h·y + i)
 *   y' = (d·x + e·y + f) / (g·x + h·y + i)
 */

export type Point = readonly [number, number];
export type Quad = readonly [Point, Point, Point, Point];
export type Mat3 = readonly [number, number, number, number, number, number, number, number, number];

/** Меньше этого определитель считаем нулём: углы на одной прямой, перенос не определён. */
const EPSILON = 1e-9;

export const IDENTITY: Mat3 = [1, 0, 0, 0, 1, 0, 0, 0, 1];

/** Четыре угла из контракта (массив пар) — или null, если разметки нет или она битая. */
export function asQuad(points: readonly (readonly number[])[] | null | undefined): Quad | null {
  if (!points || points.length !== 4) return null;
  const quad = points.map((p) => [Number(p[0]), Number(p[1])] as const);
  if (quad.some(([x, y]) => !Number.isFinite(x) || !Number.isFinite(y))) return null;
  return [quad[0]!, quad[1]!, quad[2]!, quad[3]!];
}

export function multiply(m: Mat3, n: Mat3): Mat3 {
  const [a, b, c, d, e, f, g, h, i] = m;
  const [A, B, C, D, E, F, G, H, I] = n;
  return [
    a * A + b * D + c * G,
    a * B + b * E + c * H,
    a * C + b * F + c * I,
    d * A + e * D + f * G,
    d * B + e * E + f * H,
    d * C + e * F + f * I,
    g * A + h * D + i * G,
    g * B + h * E + i * H,
    g * C + h * F + i * I,
  ];
}

/** Обратная матрица (через присоединённую); null — матрица вырождена. */
export function invert(m: Mat3): Mat3 | null {
  const [a, b, c, d, e, f, g, h, i] = m;
  const A = e * i - f * h;
  const B = -(d * i - f * g);
  const C = d * h - e * g;
  const det = a * A + b * B + c * C;
  if (Math.abs(det) < EPSILON) return null;
  const k = 1 / det;
  return [
    A * k,
    -(b * i - c * h) * k,
    (b * f - c * e) * k,
    B * k,
    (a * i - c * g) * k,
    -(a * f - c * d) * k,
    C * k,
    -(a * h - b * g) * k,
    (a * e - b * d) * k,
  ];
}

/** Приводим к виду с i = 1 — так удобнее сравнивать и так ждёт CSS. */
export function normalize(m: Mat3): Mat3 {
  const i = m[8];
  if (Math.abs(i) < EPSILON) return m;
  return m.map((v) => v / i) as unknown as Mat3;
}

export function applyHomography(m: Mat3, [x, y]: Point): Point {
  const w = m[6] * x + m[7] * y + m[8];
  return [(m[0] * x + m[1] * y + m[2]) / w, (m[3] * x + m[4] * y + m[5]) / w];
}

export function translation(dx: number, dy: number): Mat3 {
  return [1, 0, dx, 0, 1, dy, 0, 0, 1];
}

export function scaling(sx: number, sy: number = sx): Mat3 {
  return [sx, 0, 0, 0, sy, 0, 0, 0, 1];
}

/**
 * Единичный квадрат (0,0)–(1,0)–(1,1)–(0,1) → четырёхугольник quad (TL, TR, BR, BL).
 * Решение в замкнутой форме (Heckbert, «Fundamentals of Texture Mapping», 1989).
 * null — углы вырождены (три на одной прямой).
 */
export function squareToQuad(quad: Quad): Mat3 | null {
  const [[x0, y0], [x1, y1], [x2, y2], [x3, y3]] = quad;
  const dx1 = x1 - x2;
  const dx2 = x3 - x2;
  const dx3 = x0 - x1 + x2 - x3;
  const dy1 = y1 - y2;
  const dy2 = y3 - y2;
  const dy3 = y0 - y1 + y2 - y3;
  const den = dx1 * dy2 - dx2 * dy1;
  if (Math.abs(den) < EPSILON) return null;
  // Параллелограмм (dx3 = dy3 = 0) даёт g = h = 0 — обычное аффинное преобразование.
  const g = (dx3 * dy2 - dx2 * dy3) / den;
  const h = (dx1 * dy3 - dx3 * dy1) / den;
  return [x1 - x0 + g * x1, x3 - x0 + h * x3, x0, y1 - y0 + g * y1, y3 - y0 + h * y3, y0, g, h, 1];
}

/** Прямоугольник (0,0)–(width,height) → четырёхугольник quad. */
export function rectToQuad(width: number, height: number, quad: Quad): Mat3 | null {
  const square = squareToQuad(quad);
  if (!square || width <= 0 || height <= 0) return null;
  return normalize(multiply(square, scaling(1 / width, 1 / height)));
}

/** Четырёхугольник quad → прямоугольник (0,0)–(width,height): «выпрямить» номер с кадра. */
export function quadToRect(quad: Quad, width: number, height: number): Mat3 | null {
  const forward = rectToQuad(width, height, quad);
  const inverse = forward ? invert(forward) : null;
  return inverse ? normalize(inverse) : null;
}

/**
 * 16 чисел CSS matrix3d для элемента с transform-origin: 0 0.
 * CSS читает matrix3d по столбцам; z не участвует (номер плоский), w = g·x + h·y + i.
 */
export function cssMatrix3dValues(m: Mat3): readonly number[] {
  const [a, b, c, d, e, f, g, h, i] = m;
  return [a, d, 0, g, b, e, 0, h, 0, 0, 1, 0, c, f, 0, i];
}

/** Строка `matrix3d(...)` для style.transform. */
export function toCssMatrix3d(m: Mat3): string {
  const values = cssMatrix3dValues(normalize(m)).map((v) => (Object.is(v, -0) ? 0 : +v.toPrecision(10)));
  return `matrix3d(${values.join(',')})`;
}

export interface Bounds {
  x: number;
  y: number;
  width: number;
  height: number;
}

export function quadBounds(quad: Quad): Bounds {
  const xs = quad.map((p) => p[0]);
  const ys = quad.map((p) => p[1]);
  const x = Math.min(...xs);
  const y = Math.min(...ys);
  return { x, y, width: Math.max(...xs) - x, height: Math.max(...ys) - y };
}

/** Средняя ширина четырёхугольника (верхняя и нижняя стороны) — масштаб номера на кадре. */
export function quadWidth(quad: Quad): number {
  const [tl, tr, br, bl] = quad;
  return (Math.hypot(tr[0] - tl[0], tr[1] - tl[1]) + Math.hypot(br[0] - bl[0], br[1] - bl[1])) / 2;
}

export function quadCenter(quad: Quad): Point {
  return [quad.reduce((s, p) => s + p[0], 0) / 4, quad.reduce((s, p) => s + p[1], 0) / 4];
}

/** Переносит все углы преобразованием m (например, из пикселей фото в пиксели экрана). */
export function mapQuad(m: Mat3, quad: Quad): Quad {
  return [
    applyHomography(m, quad[0]),
    applyHomography(m, quad[1]),
    applyHomography(m, quad[2]),
    applyHomography(m, quad[3]),
  ];
}
