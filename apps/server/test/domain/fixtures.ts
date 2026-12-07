/**
 * Общие данные для тестов домена: демо-завод из ARCHITECTURE.md §6 и простые маршруты.
 */
import type { SettingsDTO } from '@tz/shared';
import { HOUR, MINUTE, parseLocalDate } from '@tz/shared';
import type { RouteModel } from '../../src/domain/eta';
import { preparePolyline, type GeoPoint, type LatLonTuple } from '../../src/domain/geo';
import { demoSite } from '../../src/db/seed/site/layout';

export const UTC_OFFSET_MIN = 300;
/** Ворота демо-площадки (ГИС-слой): степь у трассы KAZ01 южнее Караганды. */
export const PLANT_GATE: GeoPoint = { lat: demoSite().gate[1], lon: demoSite().gate[0] };

/** 29.11.2026, 00:00 по заводу. */
export const DAY_START = parseLocalDate('2026-11-29', UTC_OFFSET_MIN);
export const at = (hm: string): number => {
  const [h, m] = hm.split(':').map(Number);
  return DAY_START + (h ?? 0) * HOUR + (m ?? 0) * MINUTE;
};

export const SETTINGS: SettingsDTO = {
  plantName: { ru: 'Цементный завод (демо)', kk: 'Цемент зауыты (демо)', en: 'Cement plant (demo)' },
  utcOffsetMin: UTC_OFFSET_MIN,
  slotMinutes: 30,
  slotCapacity: 6,
  weighbridgeCount: 2,
  weighMinutes: 4,
  earlyToleranceMin: 20,
  graceMin: 15,
  callAheadMin: 15,
  callExpiryMin: 10,
  pLateThreshold: 0.8,
  aiMode: 'auto_safe',
  callsPaused: false,
  workdayStart: '07:00',
  workdayEnd: '21:00',
  shifts: [
    { id: 'day', name: 'Дневная', start: '08:00', end: '20:00' },
    { id: 'night', name: 'Ночная', start: '20:00', end: '08:00' },
  ],
  baselineGateWaitMin: 95,
  baselineTrucksPerShift: 96,
  baselineHourly: [6, 14, 17, 15, 11, 8, 6, 7, 9, 8, 6, 4, 3, 2],
  dispatcherPhone: '+77010000000',
  walkInReservePct: 0.15,
  maxAutoMoves: 2,
  demoMode: true,
};

/**
 * Маршрут с юга на север, оканчивающийся у ворот: n точек через равные шаги по широте
 * (1° широты ≈ 111.2 км), с лёгким зигзагом по долготе.
 */
export function northboundRoute(lengthKm: number, points = 31): LatLonTuple[] {
  const dLat = lengthKm / 111.195;
  return Array.from({ length: points }, (_, i) => {
    const f = i / (points - 1);
    const zigzag = i % 2 === 0 || i === points - 1 ? 0 : 0.0005;
    return [PLANT_GATE.lat - dLat * (1 - f), PLANT_GATE.lon + zigzag] as const;
  });
}

export function routeModel(lengthKm: number, speedKmh = 50): RouteModel {
  return {
    line: preparePolyline(northboundRoute(lengthKm)),
    speedProfileKmh: Array.from({ length: 24 }, () => speedKmh),
    kappa2: 0.0144,
    stopRateMinPerKm: 0,
  };
}
