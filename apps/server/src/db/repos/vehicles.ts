/** Машины. Ключ — нормализованный госномер (normalizePlate из @tz/shared). */
import { asc, eq, inArray } from 'drizzle-orm';
import { notFound } from '../../core/errors';
import type { Db } from '../client';
import { vehicles } from '../schema';
import type { NewVehicleRow, VehicleRow } from '../types';

export type VehiclePatch = Partial<Omit<NewVehicleRow, 'plate' | 'createdAt'>>;

export function insert(db: Db, row: NewVehicleRow): VehicleRow {
  return db.insert(vehicles).values(row).returning().get();
}

export function get(db: Db, plate: string): VehicleRow | null {
  return db.select().from(vehicles).where(eq(vehicles.plate, plate)).get() ?? null;
}

export function listByPlates(db: Db, plates: readonly string[]): VehicleRow[] {
  if (plates.length === 0) return [];
  return db
    .select()
    .from(vehicles)
    .where(inArray(vehicles.plate, [...plates]))
    .all();
}

export function listByDriver(db: Db, driverId: string): VehicleRow[] {
  return db
    .select()
    .from(vehicles)
    .where(eq(vehicles.driverId, driverId))
    .orderBy(asc(vehicles.createdAt))
    .all();
}

export function list(db: Db): VehicleRow[] {
  return db.select().from(vehicles).orderBy(asc(vehicles.plate)).all();
}

export function update(db: Db, plate: string, patch: VehiclePatch): VehicleRow {
  const row = db.update(vehicles).set(patch).where(eq(vehicles.plate, plate)).returning().get();
  if (!row) throw notFound('vehicle', plate);
  return row;
}
