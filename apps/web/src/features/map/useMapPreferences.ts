/**
 * Что показывать на карте (подложка и слои) — запоминается в браузере диспетчера.
 *
 * Подложка по умолчанию — спутник (снимок + дороги и подписи OSM), если интернет есть и у браузера,
 * и у сервера завода; без интернета — схема. Явный выбор пользователя («Спутник» / «Схема») запоминается
 * и важнее умолчания. 3D-объёмы завода включены по умолчанию.
 */
import { useCallback, useState } from 'react';
import { readStorage, writeStorage } from '@/lib/storage';
import { useBrowserOnline, useClock } from '@/lib/store';
import type { OverlayGroup } from './engine/layers';
import type { BaseLayer, OverlayToggles } from './engine/style';

/** v2: новое умолчание (спутник, 3D) — старые сохранённые «схема без 3D» его не перебивают. */
const STORAGE_KEY = 'tz.map.prefs.v2';

export const DEFAULT_OVERLAYS: OverlayToggles = { routes: true, trucks: true, geofence: true, buildings3d: true, labels: true };

export interface MapPreferences {
  /** Выбор пользователя; null — не выбирал (спутник, когда он доступен). */
  readonly base: BaseLayer | null;
  readonly overlays: OverlayToggles;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function readBase(value: unknown): BaseLayer | null {
  return value === 'satellite' || value === 'scheme' ? value : null;
}

function readPreferences(): MapPreferences {
  try {
    const raw: unknown = JSON.parse(readStorage(STORAGE_KEY) ?? 'null');
    if (!isRecord(raw)) return { base: null, overlays: DEFAULT_OVERLAYS };
    const stored = isRecord(raw.overlays) ? raw.overlays : {};
    const overlays = Object.fromEntries(
      (Object.keys(DEFAULT_OVERLAYS) as OverlayGroup[]).map((key) => [key, typeof stored[key] === 'boolean' ? stored[key] : DEFAULT_OVERLAYS[key]]),
    ) as Record<OverlayGroup, boolean>;
    return { base: readBase(raw.base), overlays };
  } catch {
    return { base: null, overlays: DEFAULT_OVERLAYS };
  }
}

export function useMapPreferences() {
  const [prefs, setPrefs] = useState<MapPreferences>(readPreferences);
  const update = useCallback((next: MapPreferences) => {
    setPrefs(next);
    writeStorage(STORAGE_KEY, JSON.stringify(next));
  }, []);
  const setBase = useCallback((base: BaseLayer) => update({ ...prefs, base }), [prefs, update]);
  const toggle = useCallback(
    (group: OverlayGroup, value: boolean) => update({ ...prefs, overlays: { ...prefs.overlays, [group]: value } }),
    [prefs, update],
  );
  return { prefs, setBase, toggle };
}

export type SatelliteBlock = 'noInternet' | 'serverOffline' | null;

/**
 * Почему спутник сейчас недоступен (null — доступен). Пока сервер не прислал часы (первая секунда), считаем
 * интернет у него есть: иначе карта на старте сначала рисовалась бы схемой и тут же перерисовывалась снимком.
 */
export function useSatelliteBlock(): SatelliteBlock {
  const browserOnline = useBrowserOnline();
  const clock = useClock();
  const serverOnline = clock ? clock.dto.online : true;
  if (!browserOnline) return 'noInternet';
  if (!serverOnline) return 'serverOffline';
  return null;
}

/** Подложка, которую рисуем сейчас: выбор пользователя (или спутник по умолчанию), но без интернета — схема. */
export function effectiveBase(preferred: BaseLayer | null, block: SatelliteBlock): BaseLayer {
  if (block) return 'scheme';
  return preferred ?? 'satellite';
}
