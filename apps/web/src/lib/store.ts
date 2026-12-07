/**
 * Маленький внешний стор для «живых» потоков, которые не нужно гонять через React Query:
 * часы завода (каждую секунду), живой вес на весах (до 4 раз в секунду) и состояние связи.
 * Подписка — через useSyncExternalStore, поэтому перерисовываются только те компоненты,
 * чей кусок состояния действительно изменился.
 */
import type { ClockDTO, ScaleStateDTO } from '@tz/shared';
import { useEffect, useReducer, useSyncExternalStore } from 'react';

// ───────────────────────── Универсальный стор ─────────────────────────

export interface Store<T> {
  getState(): T;
  setState(update: (state: T) => T): void;
  subscribe(listener: () => void): () => void;
}

export function createStore<T>(initial: T): Store<T> {
  let state = initial;
  const listeners = new Set<() => void>();
  return {
    getState: () => state,
    setState(update) {
      const next = update(state);
      if (Object.is(next, state)) return;
      state = next;
      for (const listener of listeners) listener();
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}

// ───────────────────────── Живое состояние ─────────────────────────

export const CONNECTION_STATUSES = ['idle', 'connecting', 'online', 'reconnecting'] as const;
export type ConnectionStatus = (typeof CONNECTION_STATUSES)[number];

export interface ClockSnapshot {
  dto: ClockDTO;
  /** Реальное время (Date.now()), когда показание часов было верным. */
  receivedAt: number;
}

export interface LiveState {
  clock: ClockSnapshot | null;
  scales: Readonly<Record<string, ScaleStateDTO>>;
  /** Поток событий SSE. idle — потока нет (например, водитель ещё не вошёл). */
  connection: ConnectionStatus;
  /** Реальное время последнего свежего ответа сервера (событие или API), с точностью ~5 с. */
  lastFreshAt: number | null;
  /** Если последний ответ API пришёл из офлайн-кеша — когда он был получен с сервера. */
  cachedDataAt: number | null;
}

export const liveStore = createStore<LiveState>({
  clock: null,
  scales: {},
  connection: 'idle',
  lastFreshAt: null,
  cachedDataAt: null,
});

/** Отметку «свежести» обновляем не чаще раза в 5 с, чтобы не перерисовывать подписчиков каждую секунду. */
const FRESHNESS_RESOLUTION_MS = 5_000;

export const liveActions = {
  setClock(dto: ClockDTO, receivedAt: number = Date.now()): void {
    liveStore.setState((s) => ({ ...s, clock: { dto, receivedAt } }));
  },
  setScale(dto: ScaleStateDTO): void {
    liveStore.setState((s) => ({ ...s, scales: { ...s.scales, [dto.id]: dto } }));
  },
  resetScales(): void {
    liveStore.setState((s) => ({ ...s, scales: {} }));
  },
  setConnection(connection: ConnectionStatus): void {
    liveStore.setState((s) => (s.connection === connection ? s : { ...s, connection }));
  },
  /** Сервер ответил по-настоящему (не из кеша). */
  noteFresh(at: number = Date.now()): void {
    liveStore.setState((s) => {
      const recent = s.lastFreshAt !== null && at - s.lastFreshAt < FRESHNESS_RESOLUTION_MS;
      if (recent && s.cachedDataAt === null) return s;
      return { ...s, lastFreshAt: at, cachedDataAt: null };
    });
  },
  /** Ответ пришёл из офлайн-кеша сервис-воркера; cachedAt — когда он был получен с сервера. */
  noteCached(cachedAt: number): void {
    liveStore.setState((s) => (s.cachedDataAt === cachedAt ? s : { ...s, cachedDataAt: cachedAt }));
  },
};

// ───────────────────────── Время завода ─────────────────────────

/** Время завода в момент realNow, экстраполированное от последнего показания часов. */
export function plantTimeAt(clock: ClockSnapshot | null, realNow: number): number {
  if (!clock) return realNow;
  if (clock.dto.paused) return clock.dto.now;
  return Math.round(clock.dto.now + (realNow - clock.receivedAt) * clock.dto.speed);
}

/** Текущее время завода (без подписки) — для обработчиков событий. */
export function getPlantNow(): number {
  return plantTimeAt(liveStore.getState().clock, Date.now());
}

/** Перевод реального момента (например, dataUpdatedAt запроса) во время завода. */
export function realToPlant(realMs: number): number {
  return plantTimeAt(liveStore.getState().clock, realMs);
}

// ───────────────────────── Хуки ─────────────────────────

/**
 * Подписка на кусок живого состояния. Селектор должен возвращать уже существующий объект
 * или примитив (а не собирать новый объект при каждом вызове), иначе будет бесконечная перерисовка.
 */
export function useLive<T>(selector: (state: LiveState) => T): T {
  return useSyncExternalStore(
    liveStore.subscribe,
    () => selector(liveStore.getState()),
    () => selector(liveStore.getState()),
  );
}

export function useClock(): ClockSnapshot | null {
  return useLive((s) => s.clock);
}

export function useConnectionStatus(): ConnectionStatus {
  return useLive((s) => s.connection);
}

export function useScaleReading(scaleId: string): ScaleStateDTO | undefined {
  return useLive((s) => s.scales[scaleId]);
}

/**
 * Время завода, обновляемое каждые tickMs реального времени. При ускорении ×10 секунды
 * «прыгают» по 10 — это нормально: показываем ровно то время, которое живёт на сервере.
 */
export function usePlantNow(tickMs = 1_000): number {
  const clock = useClock();
  const [, tick] = useReducer((n: number) => n + 1, 0);
  useEffect(() => {
    const id = window.setInterval(tick, tickMs);
    return () => window.clearInterval(id);
  }, [tickMs]);
  return plantTimeAt(clock, Date.now());
}

function subscribeBrowserOnline(listener: () => void): () => void {
  window.addEventListener('online', listener);
  window.addEventListener('offline', listener);
  return () => {
    window.removeEventListener('online', listener);
    window.removeEventListener('offline', listener);
  };
}

/** Есть ли у устройства сеть (по мнению браузера). */
export function useBrowserOnline(): boolean {
  return useSyncExternalStore(
    subscribeBrowserOnline,
    () => navigator.onLine,
    () => true,
  );
}
