/** Строки справочников демо-мира: точки, материалы, контрагенты, персонал, водители и машины. */
import { DAY } from '@tz/shared';
import { hashPin } from '../pin';
import type {
  NewDriverRow,
  NewMaterialRow,
  NewPointRow,
  NewStaffUserRow,
  NewSupplierRow,
  NewVehicleRow,
} from '../types';
import { makeBin } from './bin';
import type { FleetMember } from './fleet';
import type { DriverStats } from './history';
import { Rng } from './random';
import { MATERIALS, POINTS, routeIdFor, STAFF, SUPPLIERS } from './world';

export function pointRows(): NewPointRow[] {
  const allMaterials = MATERIALS.map((m) => m.id);
  return POINTS.map((p, i) => ({
    id: p.id,
    kind: p.kind,
    nameRu: p.name.ru,
    nameKk: p.name.kk,
    nameEn: p.name.en,
    // Весовые обслуживают всё; места разгрузки/погрузки — свои материалы.
    materialIds:
      p.kind === 'weighbridge' ? allMaterials : MATERIALS.filter((m) => m.pointId === p.id).map((m) => m.id),
    sort: i + 1,
  }));
}

export function materialRows(): NewMaterialRow[] {
  return MATERIALS.map((m, i) => ({
    id: m.id,
    code: m.code,
    nameRu: m.name.ru,
    nameKk: m.name.kk,
    nameEn: m.name.en,
    direction: m.direction,
    color: m.color,
    stockT: m.stockT,
    capacityT: m.capacityT,
    minStockT: m.minStockT,
    ratePerDayT: m.ratePerDayT,
    tolerancePct: m.tolerancePct,
    toleranceKg: m.toleranceKg,
    priceKztPerT: m.priceKztPerT,
    pointId: m.pointId,
    sort: i + 1,
  }));
}

export function supplierRows(): NewSupplierRow[] {
  const rng = new Rng('suppliers/bin');
  return SUPPLIERS.map((s) => ({
    id: s.id,
    name: s.name,
    bin: makeBin(rng),
    kind: s.kind,
    materialIds: [s.materialId],
    routeId: routeIdFor(s.id),
    distanceKm: s.distanceKm,
  }));
}

export function staffRows(): NewStaffUserRow[] {
  return STAFF.map((s) => ({ id: s.id, role: s.role, name: s.name, pinHash: hashPin(s.pin, s.id) }));
}

const NO_STATS: DriverStats = {
  trips: 0,
  onTimeTrips: 0,
  streak: 0,
  noShows30d: 0,
  rating: 4.5,
  etaBiasN: 0,
};

/** Водители зарегистрированы за 1–5 дней до начала пилота (разъезды по контрагентам). */
export function fleetRows(
  fleet: readonly FleetMember[],
  stats: ReadonlyMap<string, DriverStats>,
  pilotStart: number,
): { drivers: NewDriverRow[]; vehicles: NewVehicleRow[] } {
  const drivers: NewDriverRow[] = [];
  const vehicles: NewVehicleRow[] = [];
  fleet.forEach(({ driver, vehicle }, i) => {
    const createdAt = pilotStart - (1 + (i % 5)) * DAY;
    const s = stats.get(driver.id) ?? NO_STATS;
    drivers.push({ ...driver, ...s, createdAt });
    vehicles.push({ ...vehicle, driverId: driver.id, createdAt });
  });
  return { drivers, vehicles };
}
