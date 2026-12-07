/**
 * Офлайн-копия рейса в localStorage. На трассе сотни участков без связи: приложение должно открыться
 * и показать окно, очередь и QR-пропуск даже после перезапуска телефона без сети.
 * (Сервис-воркер тоже кеширует ответы API, но только в собранном приложении и только для GET.)
 *
 * Копия привязана к водителю (sub из токена): на общем телефоне чужой рейс не покажется.
 */
import { endpoints, VisitDTO, type ResOf } from '@tz/shared';
import { z } from 'zod';
import { readStorage, removeStorage, writeStorage } from '@/lib/storage';

export type DriverCurrent = ResOf<typeof endpoints.driverCurrent>;

const CURRENT_KEY = 'tz.driver.cache.current';
const TRIPS_KEY = 'tz.driver.cache.trips';
/** Сколько последних рейсов держать для экрана рейса без сети (чек взвешивания). */
const MAX_TRIPS = 10;

const CachedCurrent = z.object({
  subject: z.string(),
  /** Реальное время получения с сервера (Date.now()-шкала). */
  savedAt: z.number(),
  data: endpoints.driverCurrent.res,
});
export type CachedCurrent = z.infer<typeof CachedCurrent>;

const CachedTrips = z.object({ subject: z.string(), visits: z.array(VisitDTO) });

function readJson<T>(key: string, schema: z.ZodType<T>): T | null {
  const raw = readStorage(key);
  if (raw === null) return null;
  try {
    const parsed = schema.safeParse(JSON.parse(raw));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

export function readCurrentCache(subject: string): CachedCurrent | null {
  const cached = readJson(CURRENT_KEY, CachedCurrent);
  return cached?.subject === subject ? cached : null;
}

export function writeCurrentCache(subject: string, data: DriverCurrent, savedAt: number): void {
  writeStorage(CURRENT_KEY, JSON.stringify({ subject, savedAt, data } satisfies CachedCurrent));
}

/** Запомнить рейс целиком (последнее состояние) — для чека и итога рейса без сети. */
export function rememberTrip(subject: string, visit: VisitDTO): void {
  const cached = readJson(TRIPS_KEY, CachedTrips);
  const others = cached?.subject === subject ? cached.visits.filter((item) => item.id !== visit.id) : [];
  const visits = [visit, ...others].slice(0, MAX_TRIPS);
  writeStorage(TRIPS_KEY, JSON.stringify({ subject, visits }));
}

export function findCachedTrip(subject: string, visitId: string): VisitDTO | null {
  const cached = readJson(TRIPS_KEY, CachedTrips);
  if (cached?.subject !== subject) return null;
  return cached.visits.find((visit) => visit.id === visitId) ?? null;
}

export function clearOfflineCache(): void {
  removeStorage(CURRENT_KEY);
  removeStorage(TRIPS_KEY);
}
