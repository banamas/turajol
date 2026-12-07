/**
 * Груз и накладная рейса: сколько машина везёт на самом деле, что написано в накладной
 * и сколько она весит на платформе на каждом взвешивании.
 *
 * Привоз: накладная = факт × (1 + шум ±0,2 %); карьер «Северный» приписывает +0,5…0,7 % —
 * в пределах допуска, это видит только CUSUM. Вывоз: в накладной — заказ, завод грузит его
 * с точностью дозатора. Полная масса не превышает законную — перегрузов в демо-мире нет.
 * Живая машина жюри получает те же шумы, что и машины симулятора, — чек не выглядит «нарисованным».
 */
import type { Direction } from '@tz/shared';
import { roundTo } from '../domain/stats';
import type { Rng } from './random';
import type { SimTruck } from './world';

/** Поставщик с систематической припиской (как в истории сида). */
export const BIASED_SUPPLIER_ID = 'sup_north';
const BIAS_RANGE: readonly [number, number] = [0.005, 0.007];
const WAYBILL_NOISE = 0.002;
/** Точность дозирования цемента при погрузке. */
const LOADING_NOISE = 0.0015;
/** Тара «гуляет» на топливо и водителя, кг (σ). */
const TARE_SIGMA_KG = 40;
/** Запас до законной полной массы, кг. */
const LEGAL_MARGIN_KG = 300;
/** Остаток материала в кузове после разгрузки, кг. */
const RESIDUE_MAX_KG = 60;

export interface CargoPlan {
  readonly direction: Direction;
  /** Тара машины сегодня, кг. */
  readonly tareKg: number;
  /** Сколько груза на самом деле: привезено (привоз) или будет отгружено (вывоз), кг. */
  readonly trueNetKg: number;
  /** Нетто по накладной, кг. */
  readonly declaredKg: number;
  /** Остаток в кузове после разгрузки (привоз), кг. */
  readonly residueKg: number;
}

export type WeighingStep = 'first' | 'second';

export function designCargo(truck: SimTruck, rng: Rng): CargoPlan {
  const legalLoad = truck.maxGrossKg - truck.tareKg - LEGAL_MARGIN_KG;
  const load = Math.min(truck.maxPayloadKg * rng.uniform(0.9, 1), legalLoad);
  const tareKg = roundTo(truck.tareKg + rng.normal(0, TARE_SIGMA_KG), 10);
  const residueKg = roundTo(rng.uniform(0, RESIDUE_MAX_KG), 10);
  if (truck.direction === 'outbound') {
    const ordered = roundTo(load, 100);
    const trueNetKg = roundTo(ordered * (1 + rng.uniform(-LOADING_NOISE, LOADING_NOISE)), 10);
    return { direction: 'outbound', tareKg, trueNetKg, declaredKg: ordered, residueKg: 0 };
  }
  const trueNetKg = roundTo(load, 10);
  const bias =
    truck.supplierId === BIASED_SUPPLIER_ID
      ? rng.uniform(BIAS_RANGE[0], BIAS_RANGE[1])
      : rng.uniform(-WAYBILL_NOISE, WAYBILL_NOISE);
  return {
    direction: 'inbound',
    tareKg,
    trueNetKg,
    declaredKg: roundTo(trueNetKg * (1 + bias), 10),
    residueKg,
  };
}

/**
 * Приписка в накладной: накладная прежняя, а в кузове меньше — declared = факт × (1 + bias).
 * Кузов разгружается дочиста: расхождение на весах — ровно приписка, без случайного остатка,
 * иначе «приписка в допуске» иногда выходила бы за допуск рейса. Меняет только ещё не взвешенный привоз.
 */
export function withInflatedWaybill(cargo: CargoPlan, bias: number): CargoPlan {
  if (cargo.direction !== 'inbound') return cargo;
  return { ...cargo, trueNetKg: roundTo(cargo.declaredKg / (1 + bias), 10), residueKg: 0 };
}

/** Нагрузка на платформу на шаге взвешивания, кг. */
export function platformLoadKg(cargo: CargoPlan, step: WeighingStep): number {
  if (cargo.direction === 'inbound')
    return step === 'first' ? cargo.tareKg + cargo.trueNetKg : cargo.tareKg + cargo.residueKg;
  return step === 'first' ? cargo.tareKg : cargo.tareKg + cargo.trueNetKg;
}

/**
 * Груз машины, о которой симулятор знает только справочник (живой визит с телефона жюри):
 * тара «гуляет», в накладной обычный шум, после разгрузки в кузове остаётся немного материала —
 * как у любой машины дня. Всё в пределах допуска.
 */
export function cargoFromVehicle(
  direction: Direction,
  vehicle: { tareKg: number; maxPayloadKg: number },
  declaredKg: number | null,
  rng: Rng,
): CargoPlan {
  const declared = declaredKg ?? roundTo(vehicle.maxPayloadKg, 100);
  const tareKg = roundTo(vehicle.tareKg + rng.normal(0, TARE_SIGMA_KG), 10);
  if (direction === 'outbound') {
    const trueNetKg = roundTo(declared * (1 + rng.uniform(-LOADING_NOISE, LOADING_NOISE)), 10);
    return { direction, tareKg, trueNetKg, declaredKg: declared, residueKg: 0 };
  }
  const trueNetKg = roundTo(declared / (1 + rng.uniform(-WAYBILL_NOISE, WAYBILL_NOISE)), 10);
  return { direction, tareKg, trueNetKg, declaredKg: declared, residueKg: roundTo(rng.uniform(0, RESIDUE_MAX_KG), 10) };
}

/** Разгрузка/погрузка, мин: самосвал опрокидывается быстро, налив дольше, мешки дольше всего. */
export function processingMinutes(materialId: string, rng: Rng): number {
  if (materialId === 'cement_bag') return rng.uniform(35, 45);
  if (materialId === 'cement_bulk') return rng.uniform(15, 20);
  return rng.uniform(8, 12);
}
