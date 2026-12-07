/**
 * Регистрация сервис-воркера (public/sw.js) — только в собранном приложении: в разработке
 * кеш мешал бы видеть изменения. После регистрации передаём воркеру список уже загруженных
 * файлов сборки: при первом визите они скачались раньше, чем воркер начал работу,
 * а без них приложение водителя не откроется офлайн.
 */

function loadedOwnAssets(): string[] {
  return performance
    .getEntriesByType('resource')
    .map((entry) => entry.name)
    .filter((name) => {
      try {
        const url = new URL(name);
        return url.origin === window.location.origin && url.pathname.startsWith('/assets/');
      } catch {
        return false;
      }
    });
}

export function registerServiceWorker(): void {
  if (!import.meta.env.PROD || !('serviceWorker' in navigator)) return;
  window.addEventListener('load', () => {
    navigator.serviceWorker
      .register('/sw.js')
      .then(() => navigator.serviceWorker.ready)
      .then((registration) => {
        registration.active?.postMessage({ type: 'cache-assets', urls: loadedOwnAssets() });
      })
      .catch((error: unknown) => {
        console.warn('[sw] не удалось зарегистрировать сервис-воркер — офлайн-режим недоступен', error);
      });
  });
}
