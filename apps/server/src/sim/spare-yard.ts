/**
 * Резерв парка: машины без рейсов по плану. Из них приезжают машины без записи — редкие
 * «дикие» за день и сценарии пульта («номер не найден», «утренний наплыв»). Накладная у такой
 * машины есть, записи нет: охрана видит неизвестный номер и пропускает её как машину без записи.
 */
import { isFinalStatus } from '@tz/shared';
import type { CaptureQuality } from '../adapters';
import { designCargo, withInflatedWaybill, type CargoPlan } from './cargo';
import type { SimContext } from './context';
import { rngFor } from './random';
import type { SiteFloor } from './site';
import type { SimTruck } from './world';

export class SpareYard {
  private readonly cargo = new Map<string, CargoPlan>();
  private dispatched = 0;

  constructor(
    private readonly plates: readonly string[],
    private readonly dateKey: string,
  ) {}

  /** Свободные машины резерва: не на территории и без открытого визита. */
  available(ctx: SimContext, floor: SiteFloor): SimTruck[] {
    return this.plates
      .filter((plate) => !floor.hasPlate(plate) && !this.hasActiveVisit(plate, ctx))
      .map((plate) => ctx.world.truckByPlate(plate))
      .filter((t): t is SimTruck => t !== null);
  }

  /** Отправить машину к КПП без записи. guardPatienceMs — сколько ждать живого охранника. */
  dispatch(
    truck: SimTruck,
    ctx: SimContext,
    floor: SiteFloor,
    options: { guardPatienceMs: number | null; quality: CaptureQuality; inflateBias?: number },
  ): void {
    this.dispatched += 1;
    const rng = rngFor(this.dateKey, 'walk-in', truck.plate, this.dispatched);
    const designed = designCargo(truck, rng);
    const cargo =
      options.inflateBias === undefined ? designed : withInflatedWaybill(designed, options.inflateBias);
    const waybillId = ctx.desk.issue(ctx.services, {
      plate: truck.plate,
      driverId: truck.driverId,
      supplierId: truck.supplierId,
      materialId: truck.materialId,
      declaredNetKg: cargo.declaredKg,
    });
    this.cargo.set(truck.plate, cargo);
    floor.addWalkIn(
      truck.plate,
      {
        driverId: truck.driverId,
        phone: truck.phone,
        driverName: truck.driverName,
        materialId: truck.materialId,
        supplierId: truck.supplierId,
        waybillId,
      },
      rng,
      options,
    );
  }

  cargoOf(plate: string): CargoPlan | null {
    return this.cargo.get(plate) ?? null;
  }

  private hasActiveVisit(plate: string, ctx: SimContext): boolean {
    const truck = ctx.world.truckByPlate(plate);
    if (!truck) return true;
    const visit = ctx.services.driver.current(truck.driverId).visit;
    return visit !== null && visit.plate === plate && !isFinalStatus(visit.status);
  }
}
