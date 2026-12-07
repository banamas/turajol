/**
 * Мир симулятора: те же справочники, что в сиде (ARCHITECTURE §6), — поставщики, материалы,
 * парк машин и маршруты по настоящим дорогам (OSRM / OpenStreetMap) до ворот демо-площадки.
 * Это «истина» демо-мира: настоящая скорость на трассе, тара машин, кто каким телефоном
 * пользуется. ИИ этой истины не видит — только пинги, кнопки и весы.
 */
import type { Channel, Direction, SiteDTO, VehicleType } from '@tz/shared';
import { buildFleet } from '../db/seed/fleet';
import { buildRouteRows } from '../db/seed/routes';
import { demoSite } from '../db/seed/site/layout';
import { MATERIALS, SUPPLIERS, type MaterialSeed, type SupplierSeed } from '../db/seed/world';
import { preparePolyline, type PreparedPolyline } from '../domain/geo';
import { rngFor, weightedPick } from './random';

/** Каналы записи симулируемых водителей (машины без записи — отдельный путь через КПП). */
export type BookingChannel = Extract<Channel, 'app' | 'sms' | 'call'>;
/** Смартфон с приложением (GPS, кнопки) или кнопочный телефон (только SMS-команды). */
export type DriverDevice = 'app' | 'sms';

/** Доли каналов записи (ARCHITECTURE §6): приложение ~75 %, SMS ~15 %, звонок диспетчеру ~10 %. */
const CHANNEL_SHARES: readonly (readonly [BookingChannel, number])[] = [
  ['app', 0.75],
  ['sms', 0.15],
  ['call', 0.1],
];
/** Кто записывается звонком, примерно поровну со смартфоном и с кнопочным телефоном. */
const CALLER_SMARTPHONE_SHARE = 0.5;

export interface SimTruck {
  readonly driverId: string;
  readonly phone: string;
  readonly driverName: string;
  readonly plate: string;
  readonly vehicleType: VehicleType;
  readonly tareKg: number;
  readonly maxPayloadKg: number;
  readonly maxGrossKg: number;
  readonly supplierId: string;
  readonly materialId: string;
  readonly direction: Direction;
  /** Поправка водителя к времени в пути (доля): +0,05 — едет на 5 % дольше типичного. */
  readonly etaBias: number;
  readonly channel: BookingChannel;
  readonly device: DriverDevice;
}

export interface SimRoute {
  readonly id: string;
  readonly supplierId: string;
  readonly line: PreparedPolyline;
  /** Скорость по местным часам, км/ч (24 значения) — исходный профиль сида, не обученный. */
  readonly profileKmh: readonly number[];
  readonly typicalMinutes: number;
}

export class SimWorld {
  private readonly suppliers: ReadonlyMap<string, SupplierSeed>;
  private readonly materials: ReadonlyMap<string, MaterialSeed>;
  private readonly routes: ReadonlyMap<string, SimRoute>;
  private readonly byPlate: ReadonlyMap<string, SimTruck>;

  /** ГИС-слой демо-площадки: ворота, зона прибытия. */
  readonly site: SiteDTO = demoSite();

  private constructor(
    readonly trucks: readonly SimTruck[],
    routes: readonly SimRoute[],
  ) {
    this.suppliers = new Map(SUPPLIERS.map((s) => [s.id, s]));
    this.materials = new Map(MATERIALS.map((m) => [m.id, m]));
    this.routes = new Map(routes.map((r) => [r.supplierId, r]));
    this.byPlate = new Map(trucks.map((t) => [t.plate, t]));
  }

  /** Мир строится один раз: справочники сида детерминированы и не зависят от даты. */
  static shared(): SimWorld {
    cached ??= SimWorld.build();
    return cached;
  }

  private static build(): SimWorld {
    const routes = buildRouteRows().map((row, i): SimRoute => {
      const supplier = SUPPLIERS[i];
      if (!supplier) throw new Error(`Route without supplier: ${row.id}`);
      return {
        id: row.id,
        supplierId: supplier.id,
        line: preparePolyline(row.polyline),
        profileKmh: row.speedProfile,
        typicalMinutes: row.typicalMinutes,
      };
    });
    const trucks = buildFleet()
      .filter((m) => m.driver.simulated)
      .map((m): SimTruck => {
        const supplier = SUPPLIERS.find((s) => s.id === m.supplierId);
        const material = supplier ? MATERIALS.find((x) => x.id === supplier.materialId) : undefined;
        if (!supplier || !material) throw new Error(`Fleet member without supplier: ${m.vehicle.plate}`);
        const { channel, device } = channelOf(m.vehicle.plate);
        return {
          driverId: m.driver.id,
          phone: m.driver.phone,
          driverName: m.driver.name,
          plate: m.vehicle.plate,
          vehicleType: m.vehicle.type,
          tareKg: m.vehicle.tareKg,
          maxPayloadKg: m.vehicle.maxPayloadKg,
          maxGrossKg: m.vehicle.maxGrossKg,
          supplierId: supplier.id,
          materialId: material.id,
          direction: material.direction,
          etaBias: m.driver.etaBias,
          channel,
          device,
        };
      });
    return new SimWorld(trucks, routes);
  }

  supplier(id: string): SupplierSeed {
    const s = this.suppliers.get(id);
    if (!s) throw new Error(`Unknown supplier: ${id}`);
    return s;
  }

  material(id: string): MaterialSeed {
    const m = this.materials.get(id);
    if (!m) throw new Error(`Unknown material: ${id}`);
    return m;
  }

  allSuppliers(): readonly SupplierSeed[] {
    return SUPPLIERS;
  }

  /** Маршрут поставщика/клиента; null — у контрагента нет маршрута (не бывает в демо-мире). */
  route(supplierId: string | null): SimRoute | null {
    return supplierId === null ? null : (this.routes.get(supplierId) ?? null);
  }

  truckByPlate(plate: string): SimTruck | null {
    return this.byPlate.get(plate) ?? null;
  }

  trucksOf(supplierId: string): SimTruck[] {
    return this.trucks.filter((t) => t.supplierId === supplierId);
  }
}

let cached: SimWorld | null = null;

/** Канал и телефон водителя — привычка человека, а не случайность дня: зерно — госномер. */
function channelOf(plate: string): { channel: BookingChannel; device: DriverDevice } {
  const rng = rngFor('fleet-channel', plate);
  const channel = weightedPick(rng, CHANNEL_SHARES);
  const device: DriverDevice =
    channel === 'app'
      ? 'app'
      : channel === 'sms'
        ? 'sms'
        : rng.chance(CALLER_SMARTPHONE_SHARE)
          ? 'app'
          : 'sms';
  return { channel, device };
}
