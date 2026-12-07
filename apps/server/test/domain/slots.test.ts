import { HOUR, MINUTE } from '@tz/shared';
import { describe, expect, it } from 'vitest';
import {
  bookableCapacity,
  buildSlotGrid,
  feasibleArrivalAt,
  physicalSlotCapacity,
  recommendSlots,
  serviceRatePerMin,
  simulateQueue,
  slotCapacity,
  type SlotRecommendationInput,
} from '../../src/domain/slots';
import { at, DAY_START, SETTINGS } from './fixtures';

describe('ёмкость окна', () => {
  it('⌊0.85·2·30/8⌋ = 6, резерв 15 % → записать можно 5', () => {
    expect(physicalSlotCapacity(SETTINGS)).toBe(6);
    expect(slotCapacity(SETTINGS)).toEqual({ total: 6, reserve: 1, bookable: 5 });
  });

  it('диспетчер может только уменьшить ёмкость; одна весовая — вдвое меньше', () => {
    expect(slotCapacity({ ...SETTINGS, slotCapacity: 4 }).total).toBe(4);
    expect(slotCapacity({ ...SETTINGS, slotCapacity: 99 }).total).toBe(6);
    expect(slotCapacity({ ...SETTINGS, weighbridgeCount: 1 }).total).toBe(3);
    expect(physicalSlotCapacity({ ...SETTINGS, weighbridgeCount: 0 })).toBe(0);
  });

  it('резерв открывается за 2 часа до окна', () => {
    const cap = slotCapacity(SETTINGS);
    expect(bookableCapacity(cap, at('12:00'), at('09:00'))).toBe(5);
    expect(bookableCapacity(cap, at('12:00'), at('10:00'))).toBe(6);
  });

  it('сетка 07:00–21:00 по 30 мин = 28 окон; ночной режим переходит через полночь', () => {
    const grid = buildSlotGrid(DAY_START, SETTINGS);
    expect(grid).toHaveLength(28);
    expect(grid[0]).toEqual({ start: at('07:00'), end: at('07:30') });
    expect(grid[27]!.end).toBe(at('21:00'));
    const night = buildSlotGrid(DAY_START, { ...SETTINGS, workdayStart: '20:00', workdayEnd: '08:00' });
    expect(night).toHaveLength(24);
    expect(night[23]!.end).toBe(at('08:00') + 24 * HOUR);
  });
});

describe('флюидная модель очереди', () => {
  it('очередь растёт, когда прибытий больше, чем пропускная способность, и рассасывается после', () => {
    const mu = serviceRatePerMin(SETTINGS);
    expect(mu).toBeCloseTo(0.25, 9);
    const q = simulateQueue({
      initialQueue: 0,
      arrivalsPerMin: [...Array(20).fill(0.75), ...Array(60).fill(0)],
      serviceRatePerMin: mu,
    });
    expect(q[20]).toBeCloseTo(10, 9);
    expect(q[79]).toBe(0);
    const calm = simulateQueue({
      initialQueue: 1,
      arrivalsPerMin: Array(30).fill(0.2),
      serviceRatePerMin: mu,
    });
    expect(calm[29]).toBe(0);
  });
});

function input(overrides: Partial<SlotRecommendationInput> = {}): SlotRecommendationInput {
  return {
    now: at('07:40'),
    dayStart: DAY_START,
    settings: SETTINGS,
    bookedBySlot: new Map(),
    currentQueue: 0,
    travel: null,
    materialUrgency: 0,
    ...overrides,
  };
}

describe('рекомендация окон', () => {
  // Утренний пик: 08:00–09:30 почти заполнены, у ворот уже очередь.
  const morningRush = new Map([
    [at('08:00'), 6],
    [at('08:30'), 6],
    [at('09:00'), 5],
    [at('09:30'), 4],
  ]);

  it('«Ближайший» — самое раннее доступное окно; «Без очереди» — короткое ожидание и невысокая загрузка', () => {
    const rec = recommendSlots(input({ bookedBySlot: morningRush, currentQueue: 12 }));
    const earliest = rec.recommended.find((s) => s.tag === 'earliest')!;
    const noQueue = rec.recommended.find((s) => s.tag === 'no_queue')!;
    const firstAvailable = rec.slots.find((s) => s.available)!;
    expect(earliest.start).toBe(firstAvailable.start);
    expect(noQueue.predictedWaitMin!).toBeLessThanOrEqual(10);
    expect(noQueue.load).toBeLessThan(0.8);
    expect(noQueue.start).not.toBe(earliest.start);
    expect(rec.recommended.length).toBeLessThanOrEqual(3);
    for (const s of rec.recommended) {
      expect(s.available).toBe(true);
      expect(s.recommended).toBe(true);
    }
  });

  it('самое раннее окно спокойное — одна карточка «Без очереди» на нём, без второго «Без очереди»', () => {
    const rec = recommendSlots(input());
    const firstAvailable = rec.slots.find((s) => s.available)!;
    const noQueue = rec.slots.filter((s) => s.tag === 'no_queue');
    expect(noQueue.map((s) => s.start)).toEqual([firstAvailable.start]);
    expect(rec.slots.some((s) => s.tag === 'earliest')).toBe(false);
  });

  it('спокойных окон нет — «Без очереди» не обещаем никому', () => {
    // Все окна заполнены на 5 из 6: дальние — целиком (резерв ещё закрыт), ближние — на 83 %.
    const busy = new Map(buildSlotGrid(DAY_START, SETTINGS).map((w) => [w.start, 5] as const));
    const rec = recommendSlots(input({ bookedBySlot: busy, currentQueue: 12 }));
    expect(rec.slots.some((s) => s.available)).toBe(true);
    expect(rec.slots.some((s) => s.tag === 'no_queue')).toBe(false);
    expect(rec.slots.find((s) => s.available)!.tag).toBe('earliest');
  });

  it('прогноз ожидания выше в пиковых окнах', () => {
    const rec = recommendSlots(input({ bookedBySlot: morningRush, currentQueue: 12 }));
    const wait = (hm: string) => rec.slots.find((s) => s.start === at(hm))!.predictedWaitMin!;
    expect(wait('08:00')).toBeGreaterThan(wait('13:00'));
    expect(wait('13:00')).toBe(0);
  });

  it('заполненные окна недоступны и помечены «full»', () => {
    const rec = recommendSlots(input({ bookedBySlot: morningRush }));
    const full = rec.slots.find((s) => s.start === at('08:30'))!;
    expect(full.available).toBe(false);
    expect(full.hints).toContain('full');
  });

  it('окна раньше реального прибытия скрыты, «выезжайте в» — за P80 пути', () => {
    const travel = { medianS: 2 * 3600, sigma: 0.15 };
    const rec = recommendSlots(input({ travel }));
    expect(rec.feasibleFrom).toBe(feasibleArrivalAt(at('07:40'), travel));
    for (const s of rec.slots) expect(s.start).toBeGreaterThanOrEqual(rec.feasibleFrom);
    const first = rec.slots[0]!;
    expect(first.hints).toContain('fits_eta');
    expect(first.leaveAt!).toBeLessThan(first.start - 2 * HOUR);
    expect(first.leaveAt! % (5 * MINUTE)).toBe(0);
  });

  it('«Нужен заводу» — только при срочности сырья', () => {
    expect(recommendSlots(input()).recommended.some((s) => s.tag === 'plant_needs')).toBe(false);
    const urgent = recommendSlots(input({ materialUrgency: 0.8 }));
    const needed = urgent.recommended.find((s) => s.tag === 'plant_needs');
    expect(needed).toBeDefined();
    expect(needed!.hints).toContain('material_urgent');
    expect(needed!.start - urgent.feasibleFrom).toBeLessThanOrEqual(120 * MINUTE);
  });

  it('лучший вариант первым; у каждого ярлыка один слот', () => {
    const rec = recommendSlots(input({ bookedBySlot: morningRush, currentQueue: 12, materialUrgency: 0.8 }));
    const tags = rec.recommended.map((s) => s.tag);
    expect(new Set(tags).size).toBe(tags.length);
    expect(tags.every((t) => t !== null)).toBe(true);
  });

  it('при переносе своё место не считается занятым', () => {
    const booked = new Map([[at('10:00'), 5]]);
    const without = recommendSlots(input({ bookedBySlot: booked }));
    const own = recommendSlots(input({ bookedBySlot: booked, ownSlotStart: at('10:00') }));
    expect(without.slots.find((s) => s.start === at('10:00'))!.available).toBe(false);
    expect(own.slots.find((s) => s.start === at('10:00'))!.available).toBe(true);
  });

  it('режим «весь день» показывает прошедшие окна с подсказкой', () => {
    const rec = recommendSlots(input({ now: at('12:10'), visibility: 'all' }));
    expect(rec.slots).toHaveLength(28);
    const past = rec.slots[0]!;
    expect(past.hints).toEqual(['past']);
    expect(past.available).toBe(false);
    expect(past.predictedWaitMin).toBeNull();
  });

  it('детерминированность: одинаковый вход — одинаковый ответ', () => {
    const a = recommendSlots(input({ bookedBySlot: morningRush, currentQueue: 5 }));
    const b = recommendSlots(input({ bookedBySlot: morningRush, currentQueue: 5 }));
    expect(a).toEqual(b);
  });
});
