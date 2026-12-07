/**
 * Справочники демо-мира — точно по ARCHITECTURE §6. Одинаковы для сида, симулятора и тестов.
 * Все организации вымышленные; без служебной пометки «(демо)» — названия видит водитель.
 *
 * Геометрия здесь не задаётся: координаты точек завода — из ГИС-слоя площадки (site/layout.ts),
 * маршруты, расстояния и время в пути — из маршрутов по настоящим дорогам (geo/roads.ts).
 */
import type { Direction, PointKind, StaffRole } from '@tz/shared';
import { roadRoute } from './geo/roads';

/** Название завода — общее с ГИС-слоем площадки (там оно объявлено, чтобы не было цикла импорта). */
export { DEMO_PLANT_NAME } from './site/layout';

/** id весовых и КПП — их используют адаптеры оборудования и симулятор. */
export const GATE_ID = 'gate1';
export const GATE_CAMERA_ID = 'cam_gate1';
export const WEIGHBRIDGE_IDS = ['wb1', 'wb2'] as const;

interface I18nName {
  ru: string;
  kk: string;
  en: string;
}

export interface PointSeed {
  id: string;
  kind: PointKind;
  name: I18nName;
}

export const POINTS: readonly PointSeed[] = [
  {
    id: 'parking',
    kind: 'parking',
    name: { ru: 'Буферная стоянка', kk: 'Буферлік тұрақ', en: 'Buffer parking' },
  },
  { id: 'gate1', kind: 'gate', name: { ru: 'КПП №1', kk: '№1 өткізу пункті', en: 'Gate 1' } },
  {
    id: 'wb1',
    kind: 'weighbridge',
    name: { ru: 'Весовая №1', kk: '№1 таразы', en: 'Weighbridge 1' },
  },
  {
    id: 'wb2',
    kind: 'weighbridge',
    name: { ru: 'Весовая №2', kk: '№2 таразы', en: 'Weighbridge 2' },
  },
  {
    id: 'u_limestone',
    kind: 'unload',
    name: {
      ru: 'Приёмный бункер известняка',
      kk: 'Әктас қабылдау бункері',
      en: 'Limestone receiving hopper',
    },
  },
  {
    id: 'u_clay',
    kind: 'unload',
    name: { ru: 'Глинозапасник', kk: 'Саз қоймасы', en: 'Clay store' },
  },
  {
    id: 'u_coal',
    kind: 'unload',
    name: { ru: 'Угольный склад', kk: 'Көмір қоймасы', en: 'Coal yard' },
  },
  {
    id: 'u_gypsum',
    kind: 'unload',
    name: { ru: 'Склад гипса', kk: 'Гипс қоймасы', en: 'Gypsum store' },
  },
  {
    id: 'u_iron',
    kind: 'unload',
    name: { ru: 'Площадка добавок', kk: 'Қоспалар алаңы', en: 'Additives yard' },
  },
  {
    id: 'l_bulk',
    kind: 'load',
    name: { ru: 'Силосы цемента (налив)', kk: 'Цемент силостары (құю)', en: 'Cement silos (bulk loading)' },
  },
  {
    id: 'l_bag',
    kind: 'load',
    name: {
      ru: 'Склад тарированного цемента',
      kk: 'Қапталған цемент қоймасы',
      en: 'Bagged cement warehouse',
    },
  },
  {
    id: 'exit1',
    kind: 'exit',
    name: { ru: 'КПП №1 — выезд', kk: '№1 өткізу пункті — шығу', en: 'Gate 1 — exit' },
  },
];

export interface MaterialSeed {
  id: string;
  code: string;
  name: I18nName;
  direction: Direction;
  color: string;
  tolerancePct: number;
  toleranceKg: number;
  ratePerDayT: number;
  stockT: number;
  minStockT: number;
  capacityT: number;
  priceKztPerT: number;
  pointId: string;
  /** Машин за демо-сутки (~125) — пропорции для истории и симулятора. */
  trucksPerDay: number;
}

export const MATERIALS: readonly MaterialSeed[] = [
  {
    id: 'limestone',
    code: '00-000101',
    name: { ru: 'Известняк', kk: 'Әктас', en: 'Limestone' },
    direction: 'inbound',
    color: '#8B95A5',
    tolerancePct: 1.0,
    toleranceKg: 150,
    ratePerDayT: 1200,
    stockT: 2400,
    minStockT: 800,
    capacityT: 6000,
    priceKztPerT: 4500,
    pointId: 'u_limestone',
    trucksPerDay: 30,
  },
  {
    id: 'clay',
    code: '00-000102',
    name: { ru: 'Глина', kk: 'Саз', en: 'Clay' },
    direction: 'inbound',
    color: '#B7653A',
    tolerancePct: 2.0,
    toleranceKg: 200,
    ratePerDayT: 800,
    stockT: 1500,
    minStockT: 500,
    capacityT: 4000,
    priceKztPerT: 3000,
    pointId: 'u_clay',
    trucksPerDay: 20,
  },
  {
    id: 'coal',
    code: '00-000103',
    name: { ru: 'Уголь', kk: 'Көмір', en: 'Coal' },
    direction: 'inbound',
    color: '#374151',
    tolerancePct: 1.5,
    toleranceKg: 200,
    ratePerDayT: 450,
    stockT: 1800,
    minStockT: 600,
    capacityT: 5000,
    priceKztPerT: 16000,
    pointId: 'u_coal',
    trucksPerDay: 12,
  },
  {
    id: 'gypsum',
    code: '00-000104',
    name: { ru: 'Гипс', kk: 'Гипс', en: 'Gypsum' },
    direction: 'inbound',
    color: '#A78BFA',
    tolerancePct: 1.0,
    toleranceKg: 150,
    ratePerDayT: 160,
    stockT: 900,
    minStockT: 300,
    capacityT: 2500,
    priceKztPerT: 12000,
    pointId: 'u_gypsum',
    trucksPerDay: 5,
  },
  {
    id: 'iron',
    code: '00-000105',
    name: { ru: 'Железосодержащая добавка', kk: 'Темір қоспасы', en: 'Iron additive' },
    direction: 'inbound',
    color: '#9F1239',
    tolerancePct: 0.5,
    toleranceKg: 150,
    ratePerDayT: 120,
    stockT: 500,
    minStockT: 150,
    capacityT: 1500,
    priceKztPerT: 18000,
    pointId: 'u_iron',
    trucksPerDay: 4,
  },
  {
    id: 'cement_bulk',
    code: '00-000201',
    name: { ru: 'Цемент навалом', kk: 'Үйме цемент', en: 'Bulk cement' },
    direction: 'outbound',
    color: '#1F5FAE',
    tolerancePct: 0.3,
    toleranceKg: 100,
    ratePerDayT: 2000,
    stockT: 6000,
    minStockT: 0,
    capacityT: 9000,
    priceKztPerT: 28000,
    pointId: 'l_bulk',
    trucksPerDay: 40,
  },
  {
    id: 'cement_bag',
    code: '00-000202',
    name: { ru: 'Цемент в мешках', kk: 'Қаптағы цемент', en: 'Bagged cement' },
    direction: 'outbound',
    color: '#0891B2',
    tolerancePct: 0.5,
    toleranceKg: 100,
    ratePerDayT: 600,
    stockT: 1500,
    minStockT: 0,
    capacityT: 3000,
    priceKztPerT: 32000,
    pointId: 'l_bag',
    trucksPerDay: 14,
  },
];

export type SupplierKind = 'supplier' | 'customer';

/** Контрагент без дорожных данных: расстояние и время подставляются из маршрута по дорогам. */
interface SupplierBase {
  id: string;
  name: string;
  kind: SupplierKind;
  materialId: string;
  /** Доля машин этого материала, которую возит контрагент (для цемента навалом их двое). */
  materialShare: number;
  /** Сколько водителей с машинами закреплено (симулятору нужен запас на ~125 машин в сутки). */
  fleetSize: number;
}

export interface SupplierSeed extends SupplierBase {
  /** Расстояние по дорогам до ворот завода, км (geo/routes.json + подъездная дорога). */
  distanceKm: number;
  /** Типичное время в пути до ворот, мин (там же). */
  typicalMinutes: number;
}

/**
 * Места погрузки — точки на настоящих дорогах Карагандинской области, организации вымышленные.
 * Маршрут каждого — в geo/routes.json под тем же id.
 */
const SUPPLIER_BASE: readonly SupplierBase[] = [
  {
    id: 'sup_north',
    name: 'Карьер «Северный»',
    kind: 'supplier',
    materialId: 'limestone',
    materialShare: 1,
    fleetSize: 12,
  },
  {
    id: 'sup_clay2',
    name: 'Глиняный карьер №2',
    kind: 'supplier',
    materialId: 'clay',
    materialShare: 1,
    fleetSize: 8,
  },
  {
    id: 'sup_coal',
    name: 'Угольный терминал «Ж/д тупик»',
    kind: 'supplier',
    materialId: 'coal',
    materialShare: 1,
    fleetSize: 7,
  },
  {
    id: 'sup_gypsum',
    name: 'Гипсовый рудник «Восток»',
    kind: 'supplier',
    materialId: 'gypsum',
    materialShare: 1,
    fleetSize: 6,
  },
  {
    id: 'sup_iron',
    name: 'Рудник «Железный»',
    kind: 'supplier',
    materialId: 'iron',
    materialShare: 1,
    fleetSize: 5,
  },
  {
    id: 'cus_beton',
    name: 'Бетонный завод №1',
    kind: 'customer',
    materialId: 'cement_bulk',
    materialShare: 0.6,
    fleetSize: 13,
  },
  {
    id: 'cus_zhbi',
    name: 'ЖБИ-комбинат',
    kind: 'customer',
    materialId: 'cement_bulk',
    materialShare: 0.4,
    fleetSize: 9,
  },
  {
    id: 'cus_trade',
    name: 'Торговый дом «Цемент-Сауда»',
    kind: 'customer',
    materialId: 'cement_bag',
    materialShare: 1,
    fleetSize: 10,
  },
];

/** Контрагенты с расстоянием и временем по настоящим дорогам — единственный источник этих чисел. */
export const SUPPLIERS: readonly SupplierSeed[] = SUPPLIER_BASE.map((s) => {
  const road = roadRoute(s.id);
  return { ...s, distanceKm: road.roadKm, typicalMinutes: road.typicalMinutes };
});

export function routeIdFor(supplierId: string): string {
  return `route_${supplierId}`;
}

export interface StaffSeed {
  id: string;
  role: StaffRole;
  name: string;
  /** Демо-PIN: опубликован в документации, поэтому вне демо заменяется при старте (см. AuthService). */
  pin: string;
}

/** Персонал (демо). В демо-режиме вход по роли без PIN. */
export const STAFF: readonly StaffSeed[] = [
  { id: 'staff_dispatcher', role: 'dispatcher', name: 'Айгерим Сейтова', pin: '1111' },
  { id: 'staff_gate', role: 'gate', name: 'Охрана КПП №1', pin: '2222' },
  { id: 'staff_scale', role: 'scale', name: 'Бахыт Омаров', pin: '3333' },
  { id: 'staff_manager', role: 'manager', name: 'Директор по логистике', pin: '4444' },
  { id: 'staff_admin', role: 'admin', name: 'Администратор', pin: '0000' },
];

/** Демо-PIN сотрудника из сида; null — сотрудник заведён не сидом. */
export function demoPinOf(userId: string): string | null {
  return STAFF.find((s) => s.id === userId)?.pin ?? null;
}

export function materialById(id: string): MaterialSeed {
  const m = MATERIALS.find((x) => x.id === id);
  if (!m) throw new Error(`Unknown material: ${id}`);
  return m;
}

export function supplierById(id: string): SupplierSeed {
  const s = SUPPLIERS.find((x) => x.id === id);
  if (!s) throw new Error(`Unknown supplier: ${id}`);
  return s;
}
