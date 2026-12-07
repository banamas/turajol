/**
 * Строки таблицы routes: полилиния по настоящим дорогам до ворот завода (geo/roads.ts)
 * и профиль скорости по часам, согласованный с типичным временем маршрута.
 */
import type { NewRouteRow } from '../types';
import { roadRoute } from './geo/roads';
import { routeIdFor, SUPPLIERS, type SupplierSeed } from './world';

export { haversineKm, polylineLengthKm } from './geo/roads';

/** Совпадает со значением по умолчанию в схеме: ожидаемые остановки, мин на км. */
export const STOP_RATE_MIN_PER_KM = 0.1;

/**
 * Множитель скорости по часу суток: утренний (07–09) и вечерний (17–19) часы пик медленнее,
 * ночью трасса свободнее. Базовая скорость маршрута соответствует множителю 1 (дневные часы).
 */
const HOURLY_SPEED_FACTOR: readonly number[] = [
  1.05, 1.05, 1.05, 1.05, 1.05, 1.05, 1.0, 0.85, 0.82, 0.92, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 0.85, 0.82,
  0.92, 1.03, 1.03, 1.03, 1.03,
];

/** Грузовик тяжелее 3,5 т — не быстрее 90 км/ч даже на автомагистрали (ПДД РК). */
export const TRUCK_MAX_SPEED_KMH = 90;

const round1 = (x: number) => Math.round(x * 10) / 10;

/**
 * Профиль скорости, согласованный с типичным временем: в дневные часы
 * время в пути по профилю + ожидаемые остановки ≈ typicalMinutes.
 * Ночные часы быстрее дневных, но не выше разрешённой грузовику скорости.
 */
export function buildSpeedProfile(lengthKm: number, typicalMinutes: number): number[] {
  const drivingMinutes = typicalMinutes - STOP_RATE_MIN_PER_KM * lengthKm;
  const baseKmh = (lengthKm / drivingMinutes) * 60;
  return HOURLY_SPEED_FACTOR.map((f) => round1(Math.min(TRUCK_MAX_SPEED_KMH, baseKmh * f)));
}

export function buildRouteRow(supplier: SupplierSeed): NewRouteRow {
  const road = roadRoute(supplier.id);
  return {
    id: routeIdFor(supplier.id),
    name: `${supplier.name} → КПП №1`,
    polyline: road.polyline.map(([lat, lon]): [number, number] => [lat, lon]),
    // Пользователю показываем расстояние по дорогам; прогноз и симулятор идут по самой полилинии,
    // поэтому профиль скорости — по её длине (иначе машина приезжала бы раньше типичного времени).
    lengthKm: road.roadKm,
    typicalMinutes: road.typicalMinutes,
    speedProfile: buildSpeedProfile(road.polylineKm, road.typicalMinutes),
    stopRateMinPerKm: STOP_RATE_MIN_PER_KM,
  };
}

export function buildRouteRows(): NewRouteRow[] {
  return SUPPLIERS.map(buildRouteRow);
}
