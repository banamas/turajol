/**
 * Парк демо-мира: водители, их машины и закрепление за поставщиком/клиентом.
 * Детерминирован (не зависит от даты) — симулятор может вызвать buildFleet() и получить
 * тот же состав, что лежит в БД, вместе с закреплением водителя за контрагентом.
 */
import { isValidPlate, type Lang, type VehicleType } from '@tz/shared';
import { buildDriverIdentities } from './names';
import { Rng, UniqueGen } from './random';
import { SUPPLIERS, supplierById, type SupplierSeed } from './world';

export interface VehicleSpec {
  tareKg: readonly [number, number];
  payloadKg: readonly [number, number];
  /** Доля 6-осных составов (44 т), остальные 5-осные (40 т). */
  sixAxleShare: number;
}

/** Тара и грузоподъёмность по типам (docs/research/domain-kz.md). */
export const VEHICLE_SPECS: Readonly<Record<Exclude<VehicleType, 'grain_truck'>, VehicleSpec>> = {
  tipper_trailer: { tareKg: [15000, 17000], payloadKg: [24000, 26000], sixAxleShare: 0.6 },
  cement_tanker: { tareKg: [14000, 15000], payloadKg: [25000, 27000], sixAxleShare: 0.6 },
  flatbed: { tareKg: [14000, 15000], payloadKg: [20000, 22000], sixAxleShare: 0.3 },
  dump_truck: { tareKg: [13000, 15000], payloadKg: [20000, 25000], sixAxleShare: 0.5 },
};
type FleetVehicleType = keyof typeof VEHICLE_SPECS;

/** Какие машины возят материал: [тип, доля]. */
const VEHICLE_MIX: Readonly<Record<string, readonly (readonly [FleetVehicleType, number])[]>> = {
  limestone: [
    ['tipper_trailer', 0.75],
    ['dump_truck', 0.25],
  ],
  clay: [
    ['dump_truck', 0.75],
    ['tipper_trailer', 0.25],
  ],
  coal: [['tipper_trailer', 1]],
  gypsum: [['tipper_trailer', 1]],
  iron: [['tipper_trailer', 1]],
  cement_bulk: [['cement_tanker', 1]],
  cement_bag: [['flatbed', 1]],
};

/** Регион номера: в основном Карагандинская область (09), часть — соседние регионы. */
const REGION_WEIGHTS: readonly (readonly [string, number])[] = [
  ['09', 70],
  ['14', 8],
  ['01', 6],
  ['03', 5],
  ['16', 4],
  ['20', 4],
  ['18', 3],
];
/** Без I, O, Q — их чаще всего путает распознавание; на демо это лишний шум. */
const PLATE_LETTERS = 'ABCDEFGHJKLMNPRSTUVWXYZ';

export const MAX_GROSS_5_AXLE_KG = 40000;
export const MAX_GROSS_6_AXLE_KG = 44000;

/** Демо-водитель для живого показа (не симулируется): вход по этому номеру. */
export const DEMO_DRIVER_PHONE = '+77000000001';
const DEMO_DRIVER_NAME = 'Даурен Есимов';
const DEMO_DRIVER_SUPPLIER_ID = 'sup_clay2';

/** Телефоны симулируемых водителей — заведомо вымышленный диапазон +7 700 000 1x xx. */
const SIMULATED_PHONE_BASE = 1001;

export interface FleetDriver {
  id: string;
  phone: string;
  name: string;
  lang: Lang;
  simulated: boolean;
  /** Небольшая персональная поправка ETA (доля), как будто уже обучена на прошлых рейсах. */
  etaBias: number;
}

export interface FleetVehicle {
  plate: string;
  type: FleetVehicleType;
  tareKg: number;
  maxPayloadKg: number;
  maxGrossKg: number;
}

export interface FleetMember {
  driver: FleetDriver;
  vehicle: FleetVehicle;
  supplierId: string;
}

const round = (x: number, step: number) => Math.round(x / step) * step;

function makePlateGen(rng: Rng): (legal: boolean) => string {
  const regions = REGION_WEIGHTS.map(([code]) => code);
  const weights = REGION_WEIGHTS.map(([, w]) => w);
  const make = (legal: boolean) => () => {
    const digits = String(rng.int(1, 999)).padStart(3, '0');
    const letters = rng.string(legal ? 2 : 3, PLATE_LETTERS);
    return `${digits}${letters}${regions[rng.weightedIndex(weights)]!}`;
  };
  const person = new UniqueGen(make(false));
  const legalGen = new UniqueGen(make(true));
  return (legal) => {
    const plate = legal ? legalGen.next() : person.next();
    if (!isValidPlate(plate)) throw new Error(`Generated invalid plate: ${plate}`);
    return plate;
  };
}

function pickVehicleType(rng: Rng, materialId: string): FleetVehicleType {
  const mix = VEHICLE_MIX[materialId];
  if (!mix) throw new Error(`No vehicle mix for material ${materialId}`);
  return mix[rng.weightedIndex(mix.map(([, share]) => share))]![0];
}

function makeVehicle(rng: Rng, supplier: SupplierSeed, nextPlate: (legal: boolean) => string): FleetVehicle {
  const type = pickVehicleType(rng, supplier.materialId);
  const spec = VEHICLE_SPECS[type];
  // У клиентов (бетонные заводы, ЖБИ) — корпоративные парки с номерами юрлиц; у поставщиков — в основном частники.
  const legalShare = supplier.kind === 'customer' ? 0.6 : 0.1;
  return {
    plate: nextPlate(rng.chance(legalShare)),
    type,
    tareKg: round(rng.between(spec.tareKg[0], spec.tareKg[1]), 10),
    maxPayloadKg: round(rng.between(spec.payloadKg[0], spec.payloadKg[1]), 100),
    maxGrossKg: rng.chance(spec.sixAxleShare) ? MAX_GROSS_6_AXLE_KG : MAX_GROSS_5_AXLE_KG,
  };
}

function makeEtaBias(rng: Rng): number {
  return Math.round(Math.max(-0.1, Math.min(0.1, rng.normal() * 0.04)) * 1000) / 1000;
}

/** ~70 симулируемых водителей + один демо-водитель для живого показа. */
export function buildFleet(): FleetMember[] {
  const rng = new Rng('fleet');
  const ids = new UniqueGen(() => `drv_${rng.string(12)}`);
  const nextPlate = makePlateGen(rng);
  const totalSimulated = SUPPLIERS.reduce((s, sup) => s + sup.fleetSize, 0);
  const identities = buildDriverIdentities(rng, totalSimulated);

  const members: FleetMember[] = [];
  for (const supplier of SUPPLIERS) {
    for (let k = 0; k < supplier.fleetSize; k++) {
      const index = members.length;
      const identity = identities[index]!;
      members.push({
        driver: {
          id: ids.next(),
          phone: `+7700000${SIMULATED_PHONE_BASE + index}`,
          name: identity.name,
          lang: identity.lang,
          simulated: true,
          etaBias: makeEtaBias(rng),
        },
        vehicle: makeVehicle(rng, supplier, nextPlate),
        supplierId: supplier.id,
      });
    }
  }

  const demoSupplier = supplierById(DEMO_DRIVER_SUPPLIER_ID);
  members.push({
    driver: {
      id: 'drv_demo',
      phone: DEMO_DRIVER_PHONE,
      name: DEMO_DRIVER_NAME,
      lang: 'ru',
      simulated: false,
      etaBias: 0,
    },
    vehicle: makeVehicle(rng, demoSupplier, nextPlate),
    supplierId: demoSupplier.id,
  });
  return members;
}
