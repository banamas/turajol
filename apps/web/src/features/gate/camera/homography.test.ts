import { describe, expect, it } from 'vitest';
import {
  applyHomography,
  asQuad,
  cssMatrix3dValues,
  invert,
  mapQuad,
  multiply,
  quadBounds,
  quadToRect,
  quadWidth,
  rectToQuad,
  squareToQuad,
  toCssMatrix3d,
  type Mat3,
  type Point,
  type Quad,
} from './homography';

/** Разметка номера на фото kamaz-65115-orange (camera-library.ts). */
const KAMAZ: Quad = [
  [799, 631],
  [930, 633],
  [929, 666],
  [799, 664],
];
/** Сильная перспектива: номер сбоку под углом. */
const SKEWED: Quad = [
  [100, 40],
  [260, 80],
  [250, 130],
  [95, 110],
];

function expectPoint(actual: Point, expected: Point, digits = 6) {
  expect(actual[0]).toBeCloseTo(expected[0], digits);
  expect(actual[1]).toBeCloseTo(expected[1], digits);
}

/** Применяет 16 чисел matrix3d так, как это делает браузер: по столбцам, затем деление на w. */
function applyCss(values: readonly number[], [x, y]: Point): Point {
  const v = [x, y, 0, 1];
  const out = [0, 0, 0, 0];
  for (let row = 0; row < 4; row++) {
    for (let col = 0; col < 4; col++) out[row]! += values[col * 4 + row]! * v[col]!;
  }
  return [out[0]! / out[3]!, out[1]! / out[3]!];
}

describe('squareToQuad', () => {
  it('переводит углы единичного квадрата в углы четырёхугольника', () => {
    for (const quad of [KAMAZ, SKEWED]) {
      const m = squareToQuad(quad)!;
      expectPoint(applyHomography(m, [0, 0]), quad[0]);
      expectPoint(applyHomography(m, [1, 0]), quad[1]);
      expectPoint(applyHomography(m, [1, 1]), quad[2]);
      expectPoint(applyHomography(m, [0, 1]), quad[3]);
    }
  });

  it('для параллелограмма даёт аффинное преобразование (без перспективы)', () => {
    const m = squareToQuad([
      [10, 10],
      [110, 20],
      [110, 60],
      [10, 50],
    ])!;
    expect(m[6]).toBeCloseTo(0, 12);
    expect(m[7]).toBeCloseTo(0, 12);
  });

  it('вырожденные углы (на одной прямой) — null', () => {
    expect(
      squareToQuad([
        [0, 0],
        [1, 0],
        [2, 0],
        [3, 0],
      ]),
    ).toBeNull();
  });
});

describe('rectToQuad / quadToRect', () => {
  it('табличка 520×112 ложится углами точно в разметку', () => {
    const m = rectToQuad(520, 112, SKEWED)!;
    expectPoint(applyHomography(m, [0, 0]), SKEWED[0]);
    expectPoint(applyHomography(m, [520, 0]), SKEWED[1]);
    expectPoint(applyHomography(m, [520, 112]), SKEWED[2]);
    expectPoint(applyHomography(m, [0, 112]), SKEWED[3]);
  });

  it('перспектива: середина таблички не совпадает с серединой четырёхугольника', () => {
    const m = rectToQuad(520, 112, SKEWED)!;
    const projectedCenter = applyHomography(m, [260, 56]);
    const diagonalsCross = intersect(SKEWED[0], SKEWED[2], SKEWED[1], SKEWED[3]);
    // Центр прямоугольника в перспективе — точка пересечения диагоналей, а не среднее углов.
    expectPoint(projectedCenter, diagonalsCross, 6);
  });

  it('обратное преобразование возвращает точки на место', () => {
    const forward = rectToQuad(520, 112, KAMAZ)!;
    const back = quadToRect(KAMAZ, 520, 112)!;
    for (const p of [
      [0, 0],
      [37, 91],
      [500, 12],
      [260, 56],
    ] as const) {
      expectPoint(applyHomography(back, applyHomography(forward, p)), p);
    }
    expectPoint(applyHomography(back, KAMAZ[2]), [520, 112]);
  });

  it('нулевой размер — null', () => {
    expect(rectToQuad(0, 112, KAMAZ)).toBeNull();
  });
});

describe('invert / multiply', () => {
  it('M · M⁻¹ = E', () => {
    const m = rectToQuad(520, 112, SKEWED)!;
    const product = multiply(m, invert(m)!);
    const identity: Mat3 = [1, 0, 0, 0, 1, 0, 0, 0, 1];
    product.forEach((v, i) => expect(v / product[8]).toBeCloseTo(identity[i]!, 9));
  });

  it('вырожденная матрица не обращается', () => {
    expect(invert([1, 2, 3, 2, 4, 6, 0, 0, 1])).toBeNull();
  });
});

describe('CSS matrix3d', () => {
  it('браузер, читая числа по столбцам, переводит углы элемента в разметку', () => {
    const m = rectToQuad(520, 112, SKEWED)!;
    const values = cssMatrix3dValues(m);
    expect(values).toHaveLength(16);
    expectPoint(applyCss(values, [0, 0]), SKEWED[0]);
    expectPoint(applyCss(values, [520, 0]), SKEWED[1]);
    expectPoint(applyCss(values, [520, 112]), SKEWED[2]);
    expectPoint(applyCss(values, [0, 112]), SKEWED[3]);
  });

  it('строка для style.transform: 16 чисел, w-строка в 4-м, 8-м и 16-м числах', () => {
    const css = toCssMatrix3d(rectToQuad(520, 112, KAMAZ)!);
    expect(css.startsWith('matrix3d(')).toBe(true);
    const numbers = css.slice('matrix3d('.length, -1).split(',').map(Number);
    expect(numbers).toHaveLength(16);
    expect(numbers.every(Number.isFinite)).toBe(true);
    expect(numbers[15]).toBe(1);
    expectPoint(applyCss(numbers, [520, 112]), KAMAZ[2], 4);
  });
});

describe('вспомогательные', () => {
  it('asQuad принимает ровно 4 конечные точки', () => {
    expect(asQuad(KAMAZ)).toEqual(KAMAZ);
    expect(asQuad(null)).toBeNull();
    expect(asQuad([[1, 2]])).toBeNull();
    expect(
      asQuad([
        [0, 0],
        [1, 0],
        [1, Number.NaN],
        [0, 1],
      ]),
    ).toBeNull();
  });

  it('границы, ширина и перенос четырёхугольника', () => {
    expect(quadBounds(KAMAZ)).toEqual({ x: 799, y: 631, width: 131, height: 35 });
    expect(quadWidth(KAMAZ)).toBeCloseTo(130.5, 1);
    const moved = mapQuad([2, 0, -10, 0, 2, -20, 0, 0, 1], KAMAZ);
    expectPoint(moved[0], [1588, 1242]);
  });
});

function intersect(a: Point, b: Point, c: Point, d: Point): Point {
  const den = (a[0] - b[0]) * (c[1] - d[1]) - (a[1] - b[1]) * (c[0] - d[0]);
  const t = ((a[0] - c[0]) * (c[1] - d[1]) - (a[1] - c[1]) * (c[0] - d[0])) / den;
  return [a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1])];
}
