/**
 * Настройки завода: значения по умолчанию (демо-мир из ARCHITECTURE §6) и хранение в kv.
 * В БД лежит только то, что отличается или было сохранено; при чтении недостающие поля
 * берутся из DEFAULT_SETTINGS — так новые настройки появляются без миграций.
 */
import { SettingsDTO, type FacilityDTO } from '@tz/shared';
import { AppError } from '../core/errors';
import type { Db } from './client';
import * as kvRepo from './repos/kv';

/** Казахстан с 01.03.2024 — единый UTC+5. */
export const DEFAULT_UTC_OFFSET_MIN = 300;

export const DEFAULT_SETTINGS: SettingsDTO = {
  plantName: { ru: 'Цементный завод (демо)', kk: 'Цемент зауыты (демо)', en: 'Cement plant (demo)' },
  utcOffsetMin: DEFAULT_UTC_OFFSET_MIN,
  slotMinutes: 30,
  // ⌊ρ·весовые·окно / (2 взвешивания × 4 мин)⌋ = ⌊0.85·2·30/8⌋ = 6
  slotCapacity: 6,
  weighbridgeCount: 2,
  weighMinutes: 4,
  earlyToleranceMin: 15,
  graceMin: 15,
  callAheadMin: 15,
  callExpiryMin: 15,
  pLateThreshold: 0.8,
  // На демо ИИ действует сам, чтобы жюри видело переносы и предложения вживую;
  // на реальном пилоте первые недели — 'suggest'.
  aiMode: 'auto',
  callsPaused: false,
  workdayStart: '07:00',
  workdayEnd: '21:00',
  shifts: [
    { id: 'day', name: 'Дневная', start: '08:00', end: '20:00' },
    { id: 'night', name: 'Ночная', start: '20:00', end: '08:00' },
  ],
  baselineGateWaitMin: 95,
  baselineTrucksPerShift: 96,
  // Аудит «до внедрения», машин в час за 07…20: утренний пик выше пропускной способности (≈12,75/ч).
  baselineHourly: [6, 14, 17, 15, 11, 8, 6, 7, 9, 8, 6, 4, 3, 2],
  // Вымышленный номер из того же «демо-диапазона», что и телефоны водителей.
  dispatcherPhone: '+77000000100',
  walkInReservePct: 0.15,
  maxAutoMoves: 2,
  demoMode: true,
};

/** Карточка «Где отдохнуть» для водителя в зоне ожидания. */
export const DEFAULT_FACILITIES: readonly FacilityDTO[] = [
  {
    kind: 'parking',
    name: { ru: 'Буферная стоянка, 60 мест', kk: 'Буферлік тұрақ, 60 орын', en: 'Buffer parking, 60 spaces' },
    hours: '24/7',
  },
  {
    kind: 'toilet',
    name: { ru: 'Туалет у стоянки', kk: 'Тұрақ жанындағы дәретхана', en: 'Restroom by the parking' },
    hours: '24/7',
  },
  {
    kind: 'water',
    name: { ru: 'Питьевая вода и кипяток', kk: 'Ауыз су және ыстық су', en: 'Drinking and hot water' },
    hours: '24/7',
  },
  {
    kind: 'cafe',
    name: { ru: 'Столовая «Жол»', kk: '«Жол» асханасы', en: '“Zhol” canteen' },
    hours: '07:00–21:00',
  },
  {
    kind: 'shower',
    name: { ru: 'Душ для водителей', kk: 'Жүргізушілерге арналған душ', en: 'Drivers’ shower' },
    hours: '08:00–20:00',
  },
  {
    kind: 'prayer',
    name: { ru: 'Намазхана', kk: 'Намазхана', en: 'Prayer room' },
    hours: '24/7',
  },
];

/** Сохранённое поверх значений по умолчанию; битые/устаревшие поля отбрасываются. */
function readStoredPatch(db: Db): Partial<SettingsDTO> {
  const stored = kvRepo.get(db, kvRepo.KV_KEYS.settings);
  if (stored === null) return {};
  const parsed = SettingsDTO.partial().safeParse(stored);
  return parsed.success ? parsed.data : {};
}

export function getSettings(db: Db): SettingsDTO {
  return SettingsDTO.parse({ ...DEFAULT_SETTINGS, ...readStoredPatch(db) });
}

/**
 * Применяет изменения и сохраняет полный объект настроек.
 * Бросает AppError('validation'), если результат не проходит схему (например, slotMinutes: 0.5).
 */
export function saveSettings(db: Db, patch: Partial<SettingsDTO>): SettingsDTO {
  const parsed = SettingsDTO.safeParse({ ...getSettings(db), ...patch });
  if (!parsed.success) throw new AppError('validation', 'Invalid settings', parsed.error.issues);
  kvRepo.set(db, kvRepo.KV_KEYS.settings, parsed.data);
  return parsed.data;
}
