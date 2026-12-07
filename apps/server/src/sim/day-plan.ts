/**
 * План демо-дня (~100 рейсов по записи и ~16 машин без записи; ARCHITECTURE §6): какая машина
 * в какое окно хочет приехать, с какой персоной, когда записывается на первый рейс. Чистая функция даты: тот же день —
 * тот же план. Следующие рейсы машины водитель бронирует сам, когда закончит предыдущий.
 *
 * Окна заполняются не выше ёмкости для предварительной записи (резерв 15 % остаётся под машины
 * без записи и переносы ИИ); у многорейсовых машин между окнами — полный оборот: дорога туда
 * и обратно, погрузка у поставщика и время на заводе.
 *
 * Живая запись: в каждом окне демо оставляет свободными LIVE_BOOKING_HEADROOM мест — жюри с телефона
 * всегда может записаться и на сегодня, и на завтра. Первые рейсы (их бронируют ночью, когда резерв
 * окна ещё закрыт) занимают не больше «записываемых заранее минус запас», следующие рейсы бронируются
 * днём, за пару часов до окна, когда резерв уже открыт, — им доступно на одно место больше.
 */
import type { SettingsDTO } from '@tz/shared';
import { MINUTE, localDateKey, startOfLocalDay } from '@tz/shared';
import type { SlotParams } from '../domain/params';
import { buildSlotGrid, slotCapacity, type SlotWindow } from '../domain/slots';
import { drawPersona, type Persona } from './personas';
import { rngFor, type Rng } from './random';
import type { SimTruck, SimWorld } from './world';

/** Погрузка у поставщика (или ожидание заказа у клиента), мин. */
export const LOADING_AT_ORIGIN_MIN = 35;
/** Время на заводе с ожиданием, взвешиваниями и разгрузкой/погрузкой, мин. */
const ON_SITE_MIN: Readonly<Record<string, number>> = { cement_bulk: 55, cement_bag: 75 };
const ON_SITE_DEFAULT_MIN = 45;
/** Доля парка каждого контрагента в резерве — машины без записи и сценарии пульта. */
const SPARE_SHARE = 0.15;
/**
 * Машин без записи за обычный день (не по сценарию). Их больше, чем было бы без запаса живой записи:
 * места окна в последние полчаса перед ним жюри уже не займёт — их и занимают машины без записи
 * (обслуживаются в свободные окна, записанных не обгоняют), так завод не теряет рейсы.
 */
const DAILY_WALK_INS = 16;
/** Машины без записи приезжают с 08:00 до 19:00. */
const WALK_IN_FROM_MIN = 8 * 60;
const WALK_IN_TO_MIN = 19 * 60;
/** Первые рейсы бронируют ночью и рано утром, не позже 07:30. */
const EARLIEST_BOOKING_MIN = 10;
const LATEST_ADVANCE_BOOKING_MIN = 7 * 60 + 30;
/** Запись — не позже чем за столько до выезда. */
const BOOKING_LEAD_MIN = 20;
/** Свободных мест, которые демо в каждом окне оставляет живым записям (телефоны жюри). */
export const LIVE_BOOKING_HEADROOM = 2;

/** Вес часа 07…20 при выборе первого окна: утро плотнее, обед и вечер свободнее. */
const HOUR_WEIGHTS: readonly number[] = [
  1.0, 1.15, 1.15, 1.1, 1.0, 0.85, 0.8, 0.95, 1.0, 1.0, 0.95, 0.85, 0.7, 0.6,
];

export interface PlannedTrip {
  readonly id: string;
  readonly plate: string;
  /** Номер рейса машины за день, с 0. */
  readonly leg: number;
  readonly desiredSlotStart: number;
  readonly persona: Persona;
}

export interface PlannedWalkIn {
  readonly plate: string;
  readonly at: number;
}

export interface DayPlan {
  readonly dateKey: string;
  readonly dayStart: number;
  readonly slots: readonly SlotWindow[];
  readonly tripsByPlate: ReadonlyMap<string, readonly PlannedTrip[]>;
  /** Когда водитель бронирует первый рейс. */
  readonly firstBookingAt: ReadonlyMap<string, number>;
  /** Машины резерва: без рейсов по плану, приезжают без записи. */
  readonly spares: readonly string[];
  readonly walkIns: readonly PlannedWalkIn[];
}

export interface DayPlanInput {
  readonly world: SimWorld;
  readonly dateKey: string;
  /** 00:00 по заводу. */
  readonly dayStart: number;
  readonly slots: readonly SlotWindow[];
  /** Мест в окне для рейсов по плану (всего, включая бронируемые днём). */
  readonly bookablePerSlot: number;
  /** Из них — для первых рейсов, которые бронируют ночью (по умолчанию — все). */
  readonly firstLegPerSlot?: number;
}

export function planDay(input: DayPlanInput): DayPlan {
  const { world, dateKey, slots } = input;
  const rng = rngFor(dateKey, 'day-plan');
  const remaining = slots.map(() => input.bookablePerSlot);
  const firstLegCap = Math.min(input.bookablePerSlot, input.firstLegPerSlot ?? input.bookablePerSlot);
  const firstLegRemaining = slots.map(() => firstLegCap);
  const tripsByPlate = new Map<string, PlannedTrip[]>();
  const spares: string[] = [];

  const suppliers = [...world.allSuppliers()].sort((a, b) => cycleMin(world, b.id) - cycleMin(world, a.id));
  for (const supplier of suppliers) {
    const fleet = rng.shuffle(world.trucksOf(supplier.id));
    const spareCount = Math.max(1, Math.round(fleet.length * SPARE_SHARE));
    spares.push(...fleet.slice(0, spareCount).map((t) => t.plate));
    const working = fleet.slice(spareCount);
    const material = world.material(supplier.materialId);
    const tripCount = Math.round(material.trucksPerDay * supplier.materialShare);
    const cycleSlots = Math.ceil(cycleMin(world, supplier.id) / minutesOf(slots));
    working.forEach((truck, i) => {
      const legs = Math.floor(tripCount / working.length) + (i < tripCount % working.length ? 1 : 0);
      const starts = placeLegs(rng, { remaining, firstLegRemaining }, legs, cycleSlots);
      if (starts.length === 0) {
        spares.push(truck.plate);
        return;
      }
      tripsByPlate.set(
        truck.plate,
        starts.map((slotIdx, leg) => trip(dateKey, truck, leg, slots[slotIdx]!.start)),
      );
    });
  }

  return {
    dateKey,
    dayStart: input.dayStart,
    slots,
    tripsByPlate,
    firstBookingAt: firstBookings(world, input, tripsByPlate),
    spares,
    walkIns: planWalkIns(rng, input, spares),
  };
}

/**
 * План на сутки, в которые попадает момент now: сетка окон и ёмкость — из настроек завода.
 * За ~2 ч до окна открывается резерв (+1 место), поэтому рейсам по плану достаётся «всего минус
 * запас живой записи», а первым рейсам, забронированным ночью, — «заранее минус запас».
 */
export function planForDay(
  world: SimWorld,
  settings: SettingsDTO,
  slotParams: SlotParams,
  now: number,
): DayPlan {
  const dayStart = startOfLocalDay(now, settings.utcOffsetMin);
  const capacity = slotCapacity(settings, slotParams);
  return planDay({
    world,
    dateKey: localDateKey(now, settings.utcOffsetMin),
    dayStart,
    slots: buildSlotGrid(dayStart, settings),
    bookablePerSlot: Math.max(1, capacity.total - LIVE_BOOKING_HEADROOM),
    firstLegPerSlot: Math.max(1, capacity.bookable - LIVE_BOOKING_HEADROOM),
  });
}

/** Самое раннее событие плана — с него начинается прогрев дня. */
export function firstEventAt(plan: DayPlan): number {
  return Math.min(...plan.firstBookingAt.values(), plan.dayStart + EARLIEST_BOOKING_MIN * MINUTE);
}

export function plannedTripCount(plan: DayPlan): number {
  let n = 0;
  for (const trips of plan.tripsByPlate.values()) n += trips.length;
  return n;
}

/** Полный оборот машины: туда, обратно, погрузка у себя и время на заводе, мин. */
export function cycleMin(world: SimWorld, supplierId: string): number {
  const supplier = world.supplier(supplierId);
  return (
    2 * supplier.typicalMinutes +
    LOADING_AT_ORIGIN_MIN +
    (ON_SITE_MIN[supplier.materialId] ?? ON_SITE_DEFAULT_MIN)
  );
}

interface FreePlaces {
  /** Свободно мест в окне для любого рейса по плану. */
  readonly remaining: number[];
  /** Свободно для первого рейса (бронируется ночью, при закрытом резерве). */
  readonly firstLegRemaining: number[];
}

/** Окна рейсов машины: первое — по весу часа и свободным местам, следующие — через оборот. */
function placeLegs(rng: Rng, free: FreePlaces, legs: number, cycleSlots: number): number[] {
  if (legs === 0) return [];
  const { remaining, firstLegRemaining } = free;
  const latestFirst = remaining.length - 1 - (legs - 1) * cycleSlots;
  const candidates = remaining
    .map((left, idx) => {
      const places = Math.min(left, firstLegRemaining[idx] ?? 0);
      return [idx, idx <= Math.max(0, latestFirst) ? weightOfSlot(idx) * places : 0] as const;
    })
    .filter(([, w]) => w > 0);
  if (candidates.length === 0) return [];
  const total = candidates.reduce((s, [, w]) => s + w, 0);
  let r = rng.next() * total;
  let first = candidates[candidates.length - 1]![0];
  for (const [idx, w] of candidates) {
    r -= w;
    if (r < 0) {
      first = idx;
      break;
    }
  }
  const starts = [first];
  remaining[first]! -= 1;
  firstLegRemaining[first]! -= 1;
  for (let leg = 1; leg < legs; leg++) {
    const from = starts[starts.length - 1]! + cycleSlots + rng.int(0, 1);
    const idx = remaining.findIndex((free, i) => i >= from && free > 0);
    if (idx < 0) break;
    starts.push(idx);
    remaining[idx]! -= 1;
  }
  return starts;
}

function weightOfSlot(idx: number): number {
  return HOUR_WEIGHTS[Math.floor(idx / 2)] ?? HOUR_WEIGHTS[HOUR_WEIGHTS.length - 1]!;
}

function trip(dateKey: string, truck: SimTruck, leg: number, desiredSlotStart: number): PlannedTrip {
  return {
    id: `${truck.plate}#${leg}`,
    plate: truck.plate,
    leg,
    desiredSlotStart,
    persona: drawPersona(rngFor(dateKey, 'persona', truck.plate, leg)),
  };
}

/**
 * Первый рейс бронируют заранее: с 00:10 и не позже 07:30, но обязательно до выезда.
 * Выезд оцениваем по типичному времени маршрута с запасом.
 */
function firstBookings(
  world: SimWorld,
  input: DayPlanInput,
  trips: ReadonlyMap<string, readonly PlannedTrip[]>,
) {
  const result = new Map<string, number>();
  const earliest = input.dayStart + EARLIEST_BOOKING_MIN * MINUTE;
  for (const [plate, list] of trips) {
    const first = list[0];
    const truck = world.truckByPlate(plate);
    if (!first || !truck) continue;
    const roughDepart =
      first.desiredSlotStart - (world.supplier(truck.supplierId).typicalMinutes + 60) * MINUTE;
    const latest = Math.min(
      roughDepart - BOOKING_LEAD_MIN * MINUTE,
      input.dayStart + LATEST_ADVANCE_BOOKING_MIN * MINUTE,
    );
    const rng = rngFor(input.dateKey, 'booking-time', plate);
    result.set(plate, latest <= earliest ? earliest : Math.round(rng.uniform(earliest, latest)));
  }
  return result;
}

function planWalkIns(rng: Rng, input: DayPlanInput, spares: readonly string[]): PlannedWalkIn[] {
  const picks = rng.shuffle(spares).slice(0, DAILY_WALK_INS);
  return picks
    .map((plate) => ({
      plate,
      at: input.dayStart + Math.round(rng.uniform(WALK_IN_FROM_MIN, WALK_IN_TO_MIN)) * MINUTE,
    }))
    .sort((a, b) => a.at - b.at);
}

function minutesOf(slots: readonly SlotWindow[]): number {
  const first = slots[0];
  return first ? (first.end - first.start) / MINUTE : 30;
}
