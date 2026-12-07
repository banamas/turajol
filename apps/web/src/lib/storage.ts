/**
 * Безопасный доступ к localStorage: в приватном режиме Safari, во встроенных браузерах мессенджеров
 * и в тестах (Node) хранилища может не быть или запись бросает исключение. Приложение при этом
 * должно работать — просто без запоминания.
 */

function backend(): Storage | null {
  try {
    return typeof globalThis.localStorage === 'undefined' ? null : globalThis.localStorage;
  } catch {
    return null;
  }
}

export function readStorage(key: string): string | null {
  try {
    return backend()?.getItem(key) ?? null;
  } catch {
    return null;
  }
}

export function writeStorage(key: string, value: string): void {
  try {
    backend()?.setItem(key, value);
  } catch {
    // Квота или запрет записи — значение просто не запомнится до перезагрузки.
  }
}

export function removeStorage(key: string): void {
  try {
    backend()?.removeItem(key);
  } catch {
    // См. writeStorage.
  }
}

/** Изменения ключа из других вкладок (событие storage приходит только в «чужие» вкладки). */
export function onStorageKeyChange(keyPrefix: string, listener: () => void): () => void {
  if (typeof window === 'undefined') return () => undefined;
  const handler = (event: StorageEvent) => {
    if (event.key === null || event.key.startsWith(keyPrefix)) listener();
  };
  window.addEventListener('storage', handler);
  return () => window.removeEventListener('storage', handler);
}
