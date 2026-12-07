/**
 * План демо-дня: детерминирован по дате, ~100 рейсов по долям материалов, в каждом окне остаётся
 * запас для живой записи жюри, у многорейсовых машин между окнами — полный оборот, резерв парка есть.
 */
import { describe, expect, it } from 'vitest';
import { MINUTE } from '@tz/shared';
import { getSettings } from '../../src/db/settings';
import { DEFAULT_PARAMS } from '../../src/domain/params';
import { SimWorld, planForDay, plannedTripCount } from '../../src/sim';
import { cycleMin, LIVE_BOOKING_HEADROOM } from '../../src/sim/day-plan';
import { PERSONAS } from '../../src/sim/personas';
import { openMigratedDatabase } from '../../src/db/client';
import { NOW } from '../db/helpers';
import { DAY_START } from './helpers';

const world = SimWorld.shared();
const settings = getSettings(openMigratedDatabase().db);
const plan = planForDay(world, settings, DEFAULT_PARAMS.slots, NOW);

describe('sim day plan', () => {
  it('is deterministic for a date and differs between dates', () => {
    const again = planForDay(world, settings, DEFAULT_PARAMS.slots, NOW);
    expect([...again.tripsByPlate.entries()]).toEqual([...plan.tripsByPlate.entries()]);
    expect([...again.firstBookingAt.entries()]).toEqual([...plan.firstBookingAt.entries()]);
    const nextDay = planForDay(world, settings, DEFAULT_PARAMS.slots, NOW + 24 * 60 * MINUTE);
    expect(nextDay.dateKey).toBe('2026-11-30');
    expect([...nextDay.tripsByPlate.entries()]).not.toEqual([...plan.tripsByPlate.entries()]);
  });

  it('plans about 100 trips with the material mix of the demo world', () => {
    expect(plan.dateKey).toBe('2026-11-29');
    expect(plan.dayStart).toBe(DAY_START);
    const total = plannedTripCount(plan);
    expect(total).toBeGreaterThanOrEqual(95);
    expect(total).toBeLessThanOrEqual(112);
    const byMaterial = new Map<string, number>();
    for (const [plate, trips] of plan.tripsByPlate) {
      const material = world.truckByPlate(plate)!.materialId;
      byMaterial.set(material, (byMaterial.get(material) ?? 0) + trips.length);
    }
    expect(byMaterial.get('limestone')).toBeGreaterThanOrEqual(26);
    expect(byMaterial.get('cement_bulk')).toBeGreaterThanOrEqual(34);
    expect(byMaterial.get('iron')).toBeGreaterThanOrEqual(3);
  });

  it('leaves room for live bookings in every window and spaces trips of one truck by its cycle', () => {
    const perSlot = new Map<number, number>();
    const firstLegs = new Map<number, number>();
    for (const [plate, trips] of plan.tripsByPlate) {
      const cycle = cycleMin(world, world.truckByPlate(plate)!.supplierId) * MINUTE;
      trips.forEach((trip, i) => {
        perSlot.set(trip.desiredSlotStart, (perSlot.get(trip.desiredSlotStart) ?? 0) + 1);
        if (i === 0) firstLegs.set(trip.desiredSlotStart, (firstLegs.get(trip.desiredSlotStart) ?? 0) + 1);
        const prev = trips[i - 1];
        if (prev)
          expect(trip.desiredSlotStart - prev.desiredSlotStart).toBeGreaterThanOrEqual(cycle - 30 * MINUTE);
      });
    }
    // Окно — 6 мест (5 заранее + резерв); 2 всегда остаются живой записи, ночью — из 5 «заранее».
    for (const count of perSlot.values()) expect(count).toBeLessThanOrEqual(6 - LIVE_BOOKING_HEADROOM);
    for (const count of firstLegs.values()) expect(count).toBeLessThanOrEqual(5 - LIVE_BOOKING_HEADROOM);
    expect(Math.min(...perSlot.keys())).toBeGreaterThanOrEqual(DAY_START + 7 * 60 * MINUTE);
    expect(Math.max(...perSlot.keys())).toBeLessThanOrEqual(DAY_START + 20.5 * 60 * MINUTE);
  });

  it('books first trips in advance and keeps a spare fleet for walk-ins', () => {
    for (const [plate, at] of plan.firstBookingAt) {
      const first = plan.tripsByPlate.get(plate)![0]!;
      expect(at).toBeGreaterThanOrEqual(DAY_START);
      expect(at).toBeLessThan(first.desiredSlotStart);
    }
    expect(plan.spares.length).toBeGreaterThanOrEqual(10);
    for (const plate of plan.spares) expect(plan.tripsByPlate.has(plate)).toBe(false);
    for (const w of plan.walkIns) expect(plan.spares).toContain(w.plate);
  });

  it('mixes driver personas close to the demo world shares', () => {
    const counts = new Map<string, number>(PERSONAS.map((p) => [p, 0]));
    for (const trips of plan.tripsByPlate.values())
      for (const t of trips) counts.set(t.persona, counts.get(t.persona)! + 1);
    const total = plannedTripCount(plan);
    expect(counts.get('punctual')! / total).toBeGreaterThan(0.55);
    expect(counts.get('punctual')! / total).toBeLessThan(0.85);
    expect(counts.get('late_reporting')! + counts.get('late_silent')!).toBeGreaterThanOrEqual(8);
  });
});
