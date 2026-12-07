/**
 * Стор, который переживает перезапуск приложения: состояние в памяти (lib/store) + копия в localStorage.
 * Чтение проверяется схемой zod: после обновления приложения в хранилище может лежать старый формат —
 * тогда берём значение по умолчанию, а не падаем.
 */
import { useSyncExternalStore } from 'react';
import type { z } from 'zod';
import { readStorage, removeStorage, writeStorage } from '@/lib/storage';
import { createStore, type Store } from '@/lib/store';

export interface PersistentStore<T> extends Store<T> {
  /** Вернуть значение по умолчанию и стереть копию в хранилище. */
  reset(): void;
}

function load<T>(key: string, schema: z.ZodType<T>, fallback: T): T {
  const raw = readStorage(key);
  if (raw === null) return fallback;
  try {
    const parsed = schema.safeParse(JSON.parse(raw));
    return parsed.success ? parsed.data : fallback;
  } catch {
    return fallback;
  }
}

export function createPersistentStore<T>(key: string, schema: z.ZodType<T>, fallback: T): PersistentStore<T> {
  const store = createStore<T>(load(key, schema, fallback));
  store.subscribe(() => writeStorage(key, JSON.stringify(store.getState())));
  return {
    ...store,
    reset() {
      store.setState(() => fallback);
      removeStorage(key);
    },
  };
}

/** Подписка на кусок стора. Селектор должен возвращать существующий объект или примитив. */
export function useStoreValue<T, S>(store: Store<T>, selector: (state: T) => S): S {
  return useSyncExternalStore(
    store.subscribe,
    () => selector(store.getState()),
    () => selector(store.getState()),
  );
}
