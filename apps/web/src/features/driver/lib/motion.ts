/**
 * Местоположение и движение машины по GPS телефона: последняя точка, скорость, состояние слежения.
 * Пишет трекер (useGpsTracker), читают режим вождения, запись на окно и профиль.
 */
import { createStore } from '@/lib/store';
import type { GeoFix } from '../model/geo';
import { useStoreValue } from '../storage/persistentStore';

/**
 * off — водитель не разрешил; virtual — демо, машину ведёт симулятор; unsupported — браузер не умеет
 * (или страница открыта не по https); idle — разрешено, но рейса в ближайшие 3 ч нет;
 * active — отправляем; denied — запрещено в настройках телефона; error — нет сигнала спутников.
 */
export type GpsStatus = 'off' | 'virtual' | 'unsupported' | 'idle' | 'active' | 'denied' | 'error';

export interface MotionState {
  lastFix: GeoFix | null;
  /** Скорость по последнему замеру, км/ч; null — неизвестна. */
  speedKmh: number | null;
  status: GpsStatus;
}

export const motionStore = createStore<MotionState>({ lastFix: null, speedKmh: null, status: 'off' });

export const motionActions = {
  record(fix: GeoFix, speedKmh: number | null): void {
    motionStore.setState((state) => ({ ...state, lastFix: fix, speedKmh }));
  },
  setStatus(status: GpsStatus): void {
    motionStore.setState((state) => (state.status === status ? state : { ...state, status }));
  },
};

export function useMotion(): MotionState {
  return useStoreValue(motionStore, (state) => state);
}

/** Геолокация в браузере есть только на защищённых страницах (https или localhost). */
export function isGeolocationAvailable(): boolean {
  return typeof window !== 'undefined' && window.isSecureContext && 'geolocation' in navigator;
}

/** Последняя точка не старше maxAgeMs — для записи («откуда едете»). */
export function recentPosition(
  maxAgeMs: number,
  now: number = Date.now(),
): { lat: number; lon: number } | null {
  const fix = motionStore.getState().lastFix;
  return fix !== null && now - fix.at <= maxAgeMs ? { lat: fix.lat, lon: fix.lon } : null;
}
