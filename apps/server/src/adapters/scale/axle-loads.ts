/**
 * Как полная масса машины раскладывается по тензодатчикам 18-метровой платформы (для симулятора).
 *
 * Платформа — два модуля по 9 м на трёх парах датчиков: у въезда, на стыке модулей и у выезда.
 * Нагрузку каждой оси делим между двумя соседними парами по правилу рычага, внутри пары — левый
 * датчик чуть нагружен больше (кабина и бак со стороны водителя). Сумма долей всегда равна 1,
 * поэтому сумма показаний датчиков совпадает с весом на табло с точностью до шума.
 *
 * Развесовка по осям (доли полной массы):
 *  - самосвал (6×4): передняя ось ~30 %, задняя тележка ~70 % гружёным; порожним — 45/55;
 *  - тягач с полуприцепом (цементовоз, бортовой, зерновоз): рулевая ось, ведущая ось, тележка
 *    полуприцепа из трёх осей — гружёным 12/25/63 %, порожним 27/33/40 %.
 */
import type { VehicleType } from '@tz/shared';

export interface Axle {
  /** Расстояние от передней оси назад, м. */
  readonly offsetM: number;
  /** Доля полной массы на оси. */
  readonly share: number;
}

export type AxleLayout = readonly Axle[];

export const PLATFORM_LENGTH_M = 18;
/** Пары датчиков вдоль платформы от въезда, м. */
export const CELL_PAIR_POSITIONS_M: readonly number[] = [0.6, 9, 17.4];
export const CELL_COUNT = CELL_PAIR_POSITIONS_M.length * 2;
/** На сколько левый датчик пары нагружен больше правого (доля нагрузки пары). */
const LEFT_BIAS = 0.02;

/** Нагрузка, распределённая равномерно (контрольные гири, машина неизвестного типа). */
export const UNIFORM_LOAD: AxleLayout = [
  { offsetM: 0, share: 1 / 3 },
  { offsetM: 4.5, share: 1 / 3 },
  { offsetM: 9, share: 1 / 3 },
];

const TIPPER_LADEN: AxleLayout = [
  { offsetM: 0, share: 0.3 },
  { offsetM: 3.9, share: 0.35 },
  { offsetM: 5.25, share: 0.35 },
];
const TIPPER_EMPTY: AxleLayout = [
  { offsetM: 0, share: 0.45 },
  { offsetM: 3.9, share: 0.275 },
  { offsetM: 5.25, share: 0.275 },
];
const TRACTOR_TRAILER_LADEN: AxleLayout = [
  { offsetM: 0, share: 0.12 },
  { offsetM: 3.6, share: 0.25 },
  { offsetM: 10.2, share: 0.21 },
  { offsetM: 11.5, share: 0.21 },
  { offsetM: 12.8, share: 0.21 },
];
const TRACTOR_TRAILER_EMPTY: AxleLayout = [
  { offsetM: 0, share: 0.27 },
  { offsetM: 3.6, share: 0.33 },
  { offsetM: 10.2, share: 0.4 / 3 },
  { offsetM: 11.5, share: 0.4 / 3 },
  { offsetM: 12.8, share: 0.4 / 3 },
];

export function axleLayoutFor(vehicleType: VehicleType, laden: boolean): AxleLayout {
  switch (vehicleType) {
    case 'dump_truck':
    case 'tipper_trailer':
      return laden ? TIPPER_LADEN : TIPPER_EMPTY;
    case 'cement_tanker':
    case 'flatbed':
    case 'grain_truck':
      return laden ? TRACTOR_TRAILER_LADEN : TRACTOR_TRAILER_EMPTY;
  }
}

/**
 * Доли нагрузки на каждый датчик (въезд → выезд, в паре левый, затем правый).
 * shiftM — сдвиг машины от центра платформы: отрицательный — ближе к въезду (машина заезжает),
 * положительный — к выезду (съезжает). Машина въезжает передом, поэтому передняя ось ближе к выезду.
 */
export function cellShares(axles: AxleLayout, shiftM = 0): number[] {
  const pairs = CELL_PAIR_POSITIONS_M.map(() => 0);
  const spanM = Math.max(0, ...axles.map((a) => a.offsetM));
  const frontAt = PLATFORM_LENGTH_M / 2 + spanM / 2 + shiftM;
  const total = axles.reduce((sum, a) => sum + a.share, 0);
  for (const axle of axles) {
    const x = clamp(frontAt - axle.offsetM, CELL_PAIR_POSITIONS_M[0]!, CELL_PAIR_POSITIONS_M.at(-1)!);
    const j = Math.min(CELL_PAIR_POSITIONS_M.length - 2, CELL_PAIR_POSITIONS_M.findLastIndex((p) => p <= x));
    const from = CELL_PAIR_POSITIONS_M[j]!;
    const to = CELL_PAIR_POSITIONS_M[j + 1]!;
    const w = (x - from) / (to - from);
    pairs[j]! += (axle.share / total) * (1 - w);
    pairs[j + 1]! += (axle.share / total) * w;
  }
  return pairs.flatMap((pair) => [pair * (0.5 + LEFT_BIAS), pair * (0.5 - LEFT_BIAS)]);
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}
