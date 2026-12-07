/**
 * План истории пилота: 14 дней до «сегодня». Каждый день — набор визитов с правдоподобными
 * моментами (запись, выезд, прибытие, вызов, КПП, взвешивания, выезд с завода).
 *
 * KPI улучшаются день ото дня, как на настоящем пилоте: ожидание у ворот ~60 → ~25 мин,
 * доля заездов по окну ~55% → ~82%, утренний пик сглаживается, машин за смену больше.
 */
import { DAY, HOUR, MINUTE, toLocalParts, type Channel } from '@tz/shared';
import { DEFAULT_SETTINGS } from '../../settings';
import type { FleetMember } from '../fleet';
import type { Rng } from '../random';
import { MATERIALS, SUPPLIERS, type MaterialSeed, type SupplierSeed } from '../world';

export const HISTORY_DAYS = 14;

/** Чем закончился визит. */
export type Outcome = 'served' | 'cancelled' | 'no_show';
/** Как машина приехала относительно окна записи. */
export type ArrivalKind = 'on_window' | 'early' | 'late' | 'walk_in';

export interface DayParams {
  /** 0 — самый ранний день истории, HISTORY_DAYS − 1 — вчера. */
  index: number;
  dayStart: number;
  /** Ход пилота 0..1 — от него зависят все KPI дня. */
  progress: number;
  visitCount: number;
  bySlotShare: number;
  gateWaitMin: number;
  cancelRate: number;
  noShowRate: number;
  ettnShare: number;
}

/** Путь обслуженной машины. Выезд и вызов есть только у записанных. */
export interface ServedTimeline {
  departedAt: number | null;
  arrivedAt: number;
  calledAt: number | null;
  gateInAt: number;
  weigh1At: number;
  processingAt: number;
  weigh2At: number;
  gateOutAt: number;
}

export interface VisitPlan {
  day: DayParams;
  material: MaterialSeed;
  supplier: SupplierSeed;
  channel: Channel;
  outcome: Outcome;
  arrival: ArrivalKind;
  /** null — машина без записи. */
  slotStart: number | null;
  bookedAt: number;
  confirmedAt: number | null;
  /** Есть только у outcome = 'served'. */
  served: ServedTimeline | null;
  cancelledAt: number | null;
  noShowAt: number | null;
  /** Водитель назначается после планирования (см. assignDrivers). */
  member: FleetMember | null;
}

const { slotMinutes, slotCapacity, graceMin, baselineHourly } = DEFAULT_SETTINGS;
export const SLOT_MS = slotMinutes * MINUTE;
/** Первый час рабочего окна записи (07:00); baselineHourly описывает часы 07…20. */
const FIRST_HOUR = 7;
/** Профиль записей после внедрения: почти ровный, лёгкий спад к вечеру. */
const FLAT_HOURLY = [7, 9, 9, 9, 8, 8, 8, 8, 8, 8, 7, 6, 5, 4];
const MEAN_BASELINE = baselineHourly.reduce((s, v) => s + v, 0) / baselineHourly.length;
/**
 * Доля от средней цели дня, которую ждут машины по окну. Остальное «добирают» приехавшие
 * без записи и опоздавшие: их ставят в свободные окна, не обгоняя записанных.
 */
const IN_WINDOW_WAIT_SHARE = 0.55;
const MIN_WAIT_MIN = 4;
const MAX_WAIT_MIN = 240;
/** Последний выезд истории — не позже чем за 30 мин до полуночи. */
const DAY_END_MARGIN = 30 * MINUTE;
/** Как в KPI «по записи»: въезд на КПП в [начало окна − 15 мин, конец окна + 15 мин]. */
const BY_SLOT_TOLERANCE = 15 * MINUTE;

const toSecond = (ms: number) => Math.round(ms / 1000) * 1000;
const minutes = (m: number) => m * MINUTE;

export function buildDayParams(rng: Rng, todayStart: number, utcOffsetMin: number): DayParams[] {
  return Array.from({ length: HISTORY_DAYS }, (_, index) => {
    const dayStart = todayStart - (HISTORY_DAYS - index) * DAY;
    const progress = index / (HISTORY_DAYS - 1);
    // В воскресенье машин меньше — живой рисунок графика по дням.
    const isSunday = toLocalParts(dayStart + 12 * HOUR, utcOffsetMin).weekday === 0;
    const volume = (102 + 16 * progress) * (isSunday ? 0.8 : 1) * rng.between(0.97, 1.03);
    return {
      index,
      dayStart,
      progress,
      visitCount: Math.round(volume),
      bySlotShare: 0.55 + 0.27 * progress + rng.between(-0.015, 0.015),
      gateWaitMin: 60 - 35 * progress + rng.between(-2, 2),
      cancelRate: 0.025 - 0.01 * progress,
      noShowRate: 0.04 - 0.025 * progress,
      ettnShare: 0.08 + 0.12 * progress,
    };
  });
}

function pickMaterialAndSupplier(rng: Rng): { material: MaterialSeed; supplier: SupplierSeed } {
  const material = MATERIALS[rng.weightedIndex(MATERIALS.map((m) => m.trucksPerDay))]!;
  const candidates = SUPPLIERS.filter((s) => s.materialId === material.id);
  const supplier = candidates[rng.weightedIndex(candidates.map((s) => s.materialShare))]!;
  return { material, supplier };
}

function pickOutcome(rng: Rng, day: DayParams): Outcome {
  const r = rng.float();
  if (r < day.cancelRate) return 'cancelled';
  if (r < day.cancelRate + day.noShowRate) return 'no_show';
  return 'served';
}

/** Не по окну: 60% — приехали без записи, остальные записаны, но заметно раньше или позже. */
function pickArrival(rng: Rng, day: DayParams, outcome: Outcome): ArrivalKind {
  if (outcome !== 'served' || rng.chance(day.bySlotShare)) return 'on_window';
  if (rng.chance(0.6)) return 'walk_in';
  return rng.chance(0.5) ? 'early' : 'late';
}

/** С ходом пилота больше записей через приложение, меньше — звонком. */
function pickBookedChannel(rng: Rng, progress: number): Channel {
  const app = 0.5 + 0.15 * progress;
  const call = 0.12 - 0.05 * progress;
  const channels: Channel[] = ['app', 'sms', 'call', 'dispatcher'];
  return channels[rng.weightedIndex([app, 0.2, call, 1 - app - 0.2 - call])]!;
}

/** Часовой профиль записей: от «как было» (пик утром) к ровному. */
function bookedHourWeights(progress: number): number[] {
  const baseSum = baselineHourly.reduce((s, v) => s + v, 0);
  const flatSum = FLAT_HOURLY.reduce((s, v) => s + v, 0);
  return baselineHourly.map(
    (b, h) => (1 - progress) * (b / baseSum) + progress * (FLAT_HOURLY[h]! / flatSum),
  );
}

/** Загрузка часа относительно среднего: в пиковые часы ожидание дольше (пока пик не сглажен). */
function loadFactor(hourIndex: number, progress: number): number {
  const peak = Math.min(1.8, Math.max(0.5, baselineHourly[hourIndex]! / MEAN_BASELINE));
  return (1 - progress) * peak + progress;
}

/** Учёт занятости окон дня: не больше slotCapacity записей на окно. */
class SlotBook {
  private readonly booked = new Map<number, number>();

  constructor(private readonly dayStart: number) {}

  /** Свободное окно начиная с желаемого (до конца рабочего дня), иначе null. */
  reserve(hourIndex: number, half: 0 | 1): number | null {
    const total = baselineHourly.length * 2;
    for (let k = hourIndex * 2 + half; k < total; k++) {
      const start = this.dayStart + HOUR * FIRST_HOUR + k * SLOT_MS;
      const count = this.booked.get(start) ?? 0;
      if (count < slotCapacity) {
        this.booked.set(start, count + 1);
        return start;
      }
    }
    return null;
  }
}

/** Визит до расчёта моментов: прибытие запланировано, ожидание — «сырое», до масштабирования. */
interface Draft {
  plan: VisitPlan;
  arrivedAt: number;
  rawWaitMin: number;
  /**
   * Предел ожидания (прибытие → первое взвешивание), мин, при котором въезд на КПП ещё попадает
   * в нужный интервал: для «по окну» — до конца окна + 15 мин, для ранних — до начала окна − 15 мин
   * (их пустили раньше, на освободившееся место). null — без ограничения.
   */
  maxWaitMin: number | null;
}

/** anchor — начало окна записи, а у машины без записи — начало выбранного часа. */
function plannedArrival(rng: Rng, arrival: ArrivalKind, anchor: number): number {
  switch (arrival) {
    case 'on_window':
      return anchor + minutes(rng.between(-15, 12));
    case 'early':
      return anchor - minutes(rng.between(25, 70));
    case 'late':
      return anchor + SLOT_MS + minutes(rng.between(20, 60));
    case 'walk_in':
      return anchor + minutes(rng.between(0, 60));
  }
}

type DraftOverrides = Partial<Pick<VisitPlan, 'material' | 'supplier' | 'outcome' | 'arrival' | 'channel'>>;

function draftVisit(rng: Rng, day: DayParams, slots: SlotBook, overrides: DraftOverrides = {}): Draft | null {
  const picked = pickMaterialAndSupplier(rng);
  const material = overrides.material ?? picked.material;
  const supplier = overrides.supplier ?? picked.supplier;
  const outcome = overrides.outcome ?? pickOutcome(rng, day);
  const arrival = overrides.arrival ?? pickArrival(rng, day, outcome);
  const channel =
    overrides.channel ?? (arrival === 'walk_in' ? 'walk_in' : pickBookedChannel(rng, day.progress));

  const hourIndex = rng.weightedIndex(
    arrival === 'walk_in' ? baselineHourly : bookedHourWeights(day.progress),
  );
  const hourStart = day.dayStart + HOUR * (FIRST_HOUR + hourIndex);
  const slotStart = arrival === 'walk_in' ? null : slots.reserve(hourIndex, rng.chance(0.5) ? 1 : 0);
  if (arrival !== 'walk_in' && slotStart === null) return null;
  const arrivedAt = toSecond(plannedArrival(rng, arrival, slotStart ?? hourStart));

  return {
    plan: {
      day,
      material,
      supplier,
      channel,
      outcome,
      arrival,
      slotStart,
      bookedAt: 0,
      confirmedAt: null,
      served: null,
      cancelledAt: null,
      noShowAt: null,
      member: null,
    },
    arrivedAt,
    rawWaitMin: loadFactor(hourIndex, day.progress) * Math.exp(0.35 * rng.normal()),
    maxWaitMin: slotStart === null ? null : maxWaitFor(arrival, slotStart, arrivedAt),
  };
}

function maxWaitFor(arrival: ArrivalKind, slotStart: number, arrivedAt: number): number | null {
  // Минута запаса: КПП проходят за 1–3 мин до первого взвешивания.
  if (arrival === 'on_window') return (slotStart + SLOT_MS + BY_SLOT_TOLERANCE - MINUTE - arrivedAt) / MINUTE;
  if (arrival === 'early') return (slotStart - BY_SLOT_TOLERANCE - MINUTE - arrivedAt) / MINUTE;
  return null;
}

/** Окно записи визита; у всех, кроме машин без записи, оно есть по построению. */
function requireSlot(plan: VisitPlan): number {
  if (plan.slotStart === null) throw new Error('History plan: booked visit without a slot');
  return plan.slotStart;
}

/** Время разгрузки/погрузки, мин: самосвал опрокидывается быстро, мешки грузятся долго. */
function serviceMinutes(rng: Rng, material: MaterialSeed): number {
  if (material.id === 'cement_bag') return rng.between(35, 50);
  if (material.id === 'cement_bulk') return rng.between(15, 25);
  return rng.between(8, 15);
}

/** Запись обычно накануне, но всегда до выезда. */
function bookingMoment(rng: Rng, slotStart: number, departedAt: number): number {
  const booked = slotStart - HOUR * rng.between(3, 30);
  const latest = departedAt - 10 * MINUTE;
  return toSecond(booked <= latest ? booked : latest - minutes(rng.between(10, 110)));
}

/** «Еду» за 2 ч до окна — только в приложении и по SMS, и только если запись была раньше. */
function confirmationMoment(rng: Rng, plan: VisitPlan, departedAt: number): number | null {
  if (plan.channel !== 'app' && plan.channel !== 'sms') return null;
  const at = requireSlot(plan) - 2 * HOUR + minutes(rng.between(1, 25));
  return at > plan.bookedAt && at < departedAt ? toSecond(at) : null;
}

/**
 * Моменты обслуженного визита по прибытию и ожиданию у ворот (прибытие → первое взвешивание).
 * Рейс обязан закончиться до latestGateOutAt — история не должна «перетекать» в сегодня.
 */
function fillServed(
  rng: Rng,
  plan: VisitPlan,
  arrivedAt: number,
  waitMin: number,
  latestGateOutAt: number,
): void {
  const toProcessing = minutes(rng.between(5, 8));
  const toWeigh2 = minutes(serviceMinutes(rng, plan.material) + rng.between(2, 4));
  const toGateOut = minutes(rng.between(2, 5));
  const maxWait = latestGateOutAt - arrivedAt - toProcessing - toWeigh2 - toGateOut;
  const weigh1At = toSecond(arrivedAt + Math.max(minutes(MIN_WAIT_MIN), Math.min(minutes(waitMin), maxWait)));
  const processingAt = toSecond(weigh1At + toProcessing);
  const weigh2At = toSecond(processingAt + toWeigh2);
  const gateOutAt = toSecond(weigh2At + toGateOut);

  if (plan.arrival === 'walk_in') {
    // Без записи машину регистрирует КПП: визит создаётся в момент чтения номера.
    plan.bookedAt = arrivedAt;
    plan.served = {
      departedAt: null,
      arrivedAt,
      calledAt: null,
      gateInAt: arrivedAt,
      weigh1At,
      processingAt,
      weigh2At,
      gateOutAt,
    };
    return;
  }
  const departedAt = toSecond(arrivedAt - minutes(plan.supplier.typicalMinutes * rng.between(0.92, 1.25)));
  const gateInAt = toSecond(Math.max(arrivedAt + MINUTE, weigh1At - minutes(rng.between(1, 3))));
  const calledAt = toSecond(
    Math.min(gateInAt, Math.max(arrivedAt + MINUTE, gateInAt - minutes(rng.between(3, 7)))),
  );
  plan.bookedAt = bookingMoment(rng, requireSlot(plan), departedAt);
  plan.confirmedAt = confirmationMoment(rng, plan, departedAt);
  plan.served = { departedAt, arrivedAt, calledAt, gateInAt, weigh1At, processingAt, weigh2At, gateOutAt };
}

function fillUnserved(rng: Rng, plan: VisitPlan): void {
  const slotStart = requireSlot(plan);
  if (plan.outcome === 'cancelled') {
    // Отмена заранее — не неявка: место вернулось в общий пул.
    plan.bookedAt = toSecond(slotStart - HOUR * rng.between(6, 40));
    plan.cancelledAt = toSecond(plan.bookedAt + (slotStart - plan.bookedAt) * rng.between(0.2, 0.8));
  } else {
    plan.bookedAt = toSecond(slotStart - HOUR * rng.between(3, 30));
    plan.noShowAt = slotStart + SLOT_MS + minutes(graceMin);
  }
}

/** Визит, который должен быть в дне обязательно (рейс демо-водителя): по окну, через приложение. */
export type ForcedVisit = Pick<VisitPlan, 'material' | 'supplier'> & { member: FleetMember };

/** Все визиты одного дня; ожидания масштабируются так, чтобы среднее совпало с целью дня. */
export function planDay(rng: Rng, day: DayParams, forced: readonly ForcedVisit[]): VisitPlan[] {
  const slots = new SlotBook(day.dayStart);
  const drafts: Draft[] = [];
  for (const f of forced) {
    const overrides: DraftOverrides = { ...f, outcome: 'served', arrival: 'on_window', channel: 'app' };
    const draft = draftVisit(rng, day, slots, overrides);
    if (draft) {
      draft.plan.member = f.member;
      drafts.push(draft);
    }
  }
  // Окна могут закончиться к вечеру — тогда попытка повторяется; ёмкость дня (168) с запасом больше плана.
  for (let attempt = 0; drafts.length < day.visitCount && attempt < day.visitCount * 10; attempt++) {
    const draft = draftVisit(rng, day, slots);
    if (draft) drafts.push(draft);
  }

  const waits = scaleWaits(
    day,
    drafts.filter((d) => d.plan.outcome === 'served'),
  );
  // Запас до полуночи покрывает и задержку на проверке веса (её добавляют позже).
  const latestGateOutAt = day.dayStart + DAY - DAY_END_MARGIN;
  for (const d of drafts) {
    const wait = waits.get(d);
    if (wait === undefined) fillUnserved(rng, d.plan);
    else fillServed(rng, d.plan, d.arrivedAt, wait, latestGateOutAt);
  }
  return drafts.map((d) => d.plan);
}

const meanOf = (xs: readonly number[]) => xs.reduce((s, x) => s + x, 0) / Math.max(1, xs.length);
const clampWait = (w: number, max: number) => Math.min(max, Math.max(MIN_WAIT_MIN, w));

/**
 * Ожидание у ворот так, чтобы среднее по дню совпало с целью: записанные по окну ждут меньше
 * (и успевают въехать в своё окно), остальные — сколько осталось до цели.
 */
function scaleWaits(day: DayParams, served: readonly Draft[]): Map<Draft, number> {
  const waits = new Map<Draft, number>();
  const bounded = served.filter((d) => d.maxWaitMin !== null);
  const free = served.filter((d) => d.maxWaitMin === null);

  const boundedScale = (IN_WINDOW_WAIT_SHARE * day.gateWaitMin) / meanOf(bounded.map((d) => d.rawWaitMin));
  for (const d of bounded) waits.set(d, clampWait(d.rawWaitMin * boundedScale, d.maxWaitMin ?? MAX_WAIT_MIN));

  const boundedTotal = [...waits.values()].reduce((s, w) => s + w, 0);
  const freeTarget = Math.max(
    MIN_WAIT_MIN,
    (day.gateWaitMin * served.length - boundedTotal) / Math.max(1, free.length),
  );
  const freeScale = freeTarget / meanOf(free.map((d) => d.rawWaitMin));
  for (const d of free) waits.set(d, clampWait(d.rawWaitMin * freeScale, MAX_WAIT_MIN));
  return waits;
}
