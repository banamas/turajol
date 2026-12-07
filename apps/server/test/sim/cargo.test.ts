/**
 * Груз рейса в симуляторе: приписка «в допуске» проходит проверку каждого рейса (её ловит только
 * CUSUM), а чек живой машины жюри не выглядит «нарисованным» — у него обычные шумы.
 */
import { describe, expect, it } from 'vitest';
import { classifyDiscrepancy, computeNet, weightTolerance } from '../../src/domain/weight';
import { cargoFromVehicle, designCargo, platformLoadKg, withInflatedWaybill, type CargoPlan } from '../../src/sim/cargo';
import { rngFor } from '../../src/sim/random';
import type { SimTruck } from '../../src/sim/world';

const LIMESTONE = { tolerancePct: 1.0, toleranceKg: 150 };

const NORTH_TRUCK: SimTruck = {
  driverId: 'drv_x',
  phone: '+77000001000',
  driverName: 'Водитель',
  plate: '123ABC09',
  vehicleType: 'tipper_trailer',
  tareKg: 14000,
  maxPayloadKg: 25000,
  maxGrossKg: 40000,
  supplierId: 'sup_north',
  materialId: 'limestone',
  direction: 'inbound',
  etaBias: 0,
  channel: 'app',
  device: 'app',
};

function verdictOf(cargo: CargoPlan) {
  const { netKg } = computeNet(cargo.direction, platformLoadKg(cargo, 'first'), platformLoadKg(cargo, 'second'));
  return classifyDiscrepancy(cargo.declaredKg, netKg, weightTolerance(LIMESTONE, cargo.declaredKg));
}

describe('груз рейса', () => {
  it('приписка +0,7 % «Северного»: каждый рейс в допуске, расхождение — ровно приписка', () => {
    for (let i = 0; i < 200; i++) {
      const cargo = withInflatedWaybill(designCargo(NORTH_TRUCK, rngFor('bias', i)), 0.007);
      expect(cargo.residueKg).toBe(0);
      const { verdict, diffPct } = verdictOf(cargo);
      expect(verdict).toBe('ok');
      expect(diffPct).toBeGreaterThan(0.6);
    }
  });

  it('машина жюри: тара и нетто с обычным шумом, повторный расчёт по визиту — тот же груз', () => {
    const vehicle = { tareKg: 14000, maxPayloadKg: 22500 };
    const cargo = cargoFromVehicle('inbound', vehicle, 22500, rngFor('2026-11-29', 'live-cargo', 'vis_1'));
    expect(cargoFromVehicle('inbound', vehicle, 22500, rngFor('2026-11-29', 'live-cargo', 'vis_1'))).toEqual(cargo);
    expect(cargo.declaredKg).toBe(22500);
    expect(cargo.tareKg % 10).toBe(0);
    const receipts = Array.from({ length: 50 }, (_, i) =>
      cargoFromVehicle('inbound', vehicle, 22500, rngFor('2026-11-29', 'live-cargo', `vis_${i}`)),
    );
    expect(new Set(receipts.map((c) => c.tareKg)).size).toBeGreaterThan(1);
    expect(receipts.some((c) => verdictOf(c).diffKg !== 0)).toBe(true);
    for (const c of receipts) expect(verdictOf(c).verdict).toBe('ok');
  });
});
