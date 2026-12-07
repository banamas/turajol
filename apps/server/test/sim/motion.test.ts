/**
 * Движение по маршруту: положение не зависит от шага тиков (×1 и ×120 дают одну и ту же машину),
 * приезд и точка поломки получают точное время внутри шага, плановые остановки соблюдаются.
 */
import { describe, expect, it } from 'vitest';
import { HOUR, MINUTE } from '@tz/shared';
import { STOP_RATE_MIN_PER_KM, TRUCK_MAX_SPEED_KMH } from '../../src/db/seed/routes';
import { demoSite } from '../../src/db/seed/site/layout';
import { createRng } from '../../src/domain/stats';
import {
  advanceDrive,
  departureFor,
  estimateArrival,
  estimateArrivalFrom,
  planDriveProfile,
  positionOf,
  remainingM,
  speedAt,
  startDrive,
  type DriveEnv,
  type DriveProfile,
} from '../../src/sim/motion';
import { SimWorld } from '../../src/sim';
import { DAY_START } from './helpers';

const world = SimWorld.shared();
const route = world.route('sup_north')!;
const env: DriveEnv = { utcOffsetMin: 300, trafficFactor: () => 1.1 };
const DEPART = DAY_START + 7 * 60 * MINUTE;

function driveWithStep(profile: DriveProfile, stepMs: number, until: number) {
  const state = startDrive(DEPART);
  let arrivedAt: number | null = null;
  for (let t = DEPART; t < until && arrivedAt === null;) {
    t = Math.min(until, t + stepMs);
    arrivedAt = advanceDrive(state, route, profile, env, t).arrivedAt;
  }
  return { state, arrivedAt };
}

describe('sim motion', () => {
  const profile = planDriveProfile(route, 0.03, createRng(7));

  it('gives the same position for small and huge ticks (no teleport, no lost arrival)', () => {
    const midway = DEPART + 25 * MINUTE;
    const fine = driveWithStep(profile, 250, midway);
    const coarse = driveWithStep(profile, 10 * MINUTE, midway);
    expect(Math.abs(fine.state.distanceM - coarse.state.distanceM)).toBeLessThan(1);

    const end = DEPART + 3 * 60 * MINUTE;
    const fineEnd = driveWithStep(profile, 1_000, end);
    const coarseEnd = driveWithStep(profile, 60 * MINUTE, end);
    expect(fineEnd.arrivedAt).not.toBeNull();
    expect(Math.abs(fineEnd.arrivedAt! - coarseEnd.arrivedAt!)).toBeLessThan(1_000);
    expect(coarseEnd.state.distanceM).toBe(route.line.totalM);
  });

  it('arrives close to the typical route time and plans the departure for a target arrival', () => {
    const arrival = estimateArrival(route, profile, env, DEPART);
    const minutes = (arrival - DEPART) / MINUTE;
    expect(minutes).toBeGreaterThan(route.typicalMinutes * 0.8);
    expect(minutes).toBeLessThan(route.typicalMinutes * 1.6);

    const target = DAY_START + 9 * 60 * MINUTE;
    const departAt = departureFor(route, profile, env, target);
    expect(Math.abs(estimateArrival(route, profile, env, departAt) - target)).toBeLessThan(2 * MINUTE);
  });

  it('stops exactly at the breakdown point inside a large step', () => {
    const haltAtM = route.line.totalM * 0.4;
    const state = startDrive(DEPART);
    const step = advanceDrive(state, route, profile, env, DEPART + 4 * 60 * MINUTE, { haltAtM });
    expect(step.haltedAt).not.toBeNull();
    expect(state.distanceM).toBe(haltAtM);
    expect(state.at).toBe(step.haltedAt);
    expect(step.arrivedAt).toBeNull();
  });

  it('makes planned roadside stops and lets a slowdown delay the arrival', () => {
    const stops = { ...profile, stops: [{ atM: 5_000, durationMs: 6 * MINUTE }] };
    const withStop = estimateArrival(route, stops, env, DEPART);
    const without = estimateArrival(route, { ...profile, stops: [] }, env, DEPART);
    expect(withStop - without).toBeGreaterThan(5.9 * MINUTE);
    expect(withStop - without).toBeLessThan(6.5 * MINUTE);

    const state = startDrive(DEPART);
    advanceDrive(state, route, profile, env, DEPART + 10 * MINUTE);
    const normal = estimateArrivalFrom(route, profile, env, state);
    const crawling = estimateArrivalFrom(route, profile, env, state, 0.2);
    expect(crawling).toBeGreaterThan(normal + 30 * MINUTE);
    expect(remainingM(route, state)).toBeGreaterThan(0);
  });

  it('drives every real road route to the plant gate in its typical time, never faster than a truck may', () => {
    const [gateLon, gateLat] = demoSite().gate;
    const steady: DriveProfile = { speedFactor: 1, wavePhase: 0, stops: [] };
    const reckless: DriveProfile = { speedFactor: 1.3, wavePhase: 0, stops: [] };
    const freeRoad: DriveEnv = { utcOffsetMin: 300, trafficFactor: () => 0.5 };
    const noon = DAY_START + 12 * HOUR;
    for (const supplier of world.allSuppliers()) {
      const r = world.route(supplier.id)!;
      const end = positionOf(r, { ...startDrive(DEPART), distanceM: r.line.totalM });
      expect(end.lat).toBeCloseTo(gateLat, 6);
      expect(end.lon).toBeCloseTo(gateLon, 6);
      // Днём без остановок и пробок: типичное время минус ожидаемые остановки (±2 мин).
      const km = r.line.totalM / 1000;
      const minutes = (estimateArrival(r, steady, { utcOffsetMin: 300, trafficFactor: () => 1 }, noon) - noon) / MINUTE;
      expect(Math.abs(minutes - (r.typicalMinutes - STOP_RATE_MIN_PER_KM * km)), supplier.id).toBeLessThan(2);
      for (let h = 0; h < 24; h++) {
        expect(speedAt(r, reckless, freeRoad, DAY_START + h * HOUR) * 3.6).toBeLessThanOrEqual(TRUCK_MAX_SPEED_KMH + 1e-9);
      }
    }
    expect(world.route('sup_gypsum')!.typicalMinutes).toBeGreaterThan(110);
    expect(world.route('sup_iron')!.typicalMinutes).toBeGreaterThan(260);
  });
});
