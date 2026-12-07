/**
 * Сервис-воркер «Тура Жол». Написан вручную, без генераторов, чтобы каждое правило было на виду.
 *
 * Зачем: водитель едет по трассе, где связи нет на сотнях участков. Приложение должно открываться
 * и показывать последний известный рейс (окно, очередь, QR-пропуск) без сети.
 *
 * Правила:
 *  - /assets/* (файлы сборки с хешем в имени, неизменяемые) — cache-first;
 *  - переходы по страницам (SPA) — network-first с таймаутом, запасной вариант — index.html из кеша;
 *  - GET /api/bootstrap и GET /api/driver/visits/current — network-first, без сети — последний ответ
 *    из кеша с заголовком X-TZ-Cached-At (клиент показывает «данные на 10:42»);
 *  - остальной /api (в том числе поток событий /api/events и все изменения) — не трогаем;
 *  - /map/* (подложка карты region.pmtiles, шрифты, значки) — не трогаем: карта читает файл кусками
 *    (HTTP Range), а кеш сервис-воркера отдал бы целый файл вместо куска и сломал бы подложку.
 *
 * Сообщения от страницы:
 *  - { type: 'cache-assets', urls: string[] } — докешировать уже загруженные файлы сборки;
 *  - { type: 'clear-api-cache' } — стереть кеш API (выход водителя из аккаунта).
 */
'use strict';

// v4 — иконки TURA JOL пересобраны из исходника логотипа: старые картинки из кеша должны уйти.
const VERSION = 'v4';
const SHELL_CACHE = `tz-shell-${VERSION}`;
const ASSET_CACHE = `tz-assets-${VERSION}`;
const API_CACHE = `tz-api-${VERSION}`;
const KNOWN_CACHES = [SHELL_CACHE, ASSET_CACHE, API_CACHE];

const SHELL_URLS = [
  '/index.html',
  '/manifest.webmanifest',
  '/favicon.ico',
  '/favicon.png',
  '/brand/mark-128.png',
  '/brand/mark-256.png',
  '/icons/icon-192.png',
  '/icons/icon-512.png',
  '/icons/icon-maskable-512.png',
  '/icons/apple-touch-icon.png',
];
const OFFLINE_API_PATHS = ['/api/bootstrap', '/api/driver/visits/current'];
const CACHED_AT_HEADER = 'X-TZ-Cached-At';

const NAVIGATION_TIMEOUT_MS = 4000;
const API_TIMEOUT_MS = 6000;
/** Старые файлы сборок не копим бесконечно: телефоны водителей — бюджетные. */
const MAX_ASSET_ENTRIES = 150;

self.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      const shell = await caches.open(SHELL_CACHE);
      await shell.addAll(SHELL_URLS);
      await precacheEntryAssets(shell);
      await self.skipWaiting();
    })(),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      const names = await caches.keys();
      await Promise.all(names.filter((name) => !KNOWN_CACHES.includes(name)).map((name) => caches.delete(name)));
      await self.clients.claim();
    })(),
  );
});

self.addEventListener('message', (event) => {
  const message = event.data;
  if (!message || typeof message !== 'object') return;
  if (message.type === 'cache-assets' && Array.isArray(message.urls)) {
    event.waitUntil(cacheAssetUrls(message.urls));
  } else if (message.type === 'clear-api-cache') {
    event.waitUntil(caches.delete(API_CACHE));
  }
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith('/map/')) return;
  // Сайт проекта (/site) — отдельные страницы: не кешируем и не подменяем ими оболочку приложения.
  if (url.pathname === '/site' || url.pathname.startsWith('/site/')) return;

  if (url.pathname.startsWith('/api/')) {
    if (OFFLINE_API_PATHS.includes(url.pathname)) event.respondWith(networkFirstApi(event, request));
    return;
  }
  if (request.mode === 'navigate') {
    event.respondWith(networkFirstNavigation(event, request));
    return;
  }
  if (url.pathname.startsWith('/assets/')) {
    event.respondWith(cacheFirst(request, ASSET_CACHE));
    return;
  }
  if (SHELL_URLS.includes(url.pathname)) {
    event.respondWith(cacheFirst(request, SHELL_CACHE));
  }
});

/** Файлы, на которые ссылается index.html (вход приложения, стили), — в кеш сразу при установке. */
async function precacheEntryAssets(shell) {
  const response = await shell.match('/index.html');
  if (!response) return;
  const html = await response.text();
  const urls = [...html.matchAll(/(?:src|href)="(\/assets\/[^"]+)"/g)].map((match) => match[1]);
  await cacheAssetUrls(urls);
}

async function cacheAssetUrls(urls) {
  const cache = await caches.open(ASSET_CACHE);
  const own = urls
    .map((raw) => {
      try {
        return new URL(raw, self.location.origin);
      } catch {
        return null;
      }
    })
    .filter((url) => url !== null && url.origin === self.location.origin && url.pathname.startsWith('/assets/'));
  await Promise.all(
    own.map(async (url) => {
      if (await cache.match(url.pathname)) return;
      try {
        const response = await fetch(url.pathname);
        if (response.ok) await cache.put(url.pathname, response);
      } catch {
        // Нет сети — файл докешируется при следующем открытии.
      }
    }),
  );
  await trimCache(cache, MAX_ASSET_ENTRIES);
}

async function trimCache(cache, maxEntries) {
  const keys = await cache.keys();
  const excess = keys.length - maxEntries;
  for (let i = 0; i < excess; i++) await cache.delete(keys[i]);
}

async function cacheFirst(request, cacheName) {
  const cache = await caches.open(cacheName);
  const cached = await cache.match(request);
  if (cached) return cached;
  const response = await fetch(request);
  if (response.ok) await cache.put(request, response.clone());
  return response;
}

async function networkFirstNavigation(event, request) {
  const shell = await caches.open(SHELL_CACHE);
  const network = fetch(request).then(async (response) => {
    const isHtml = (response.headers.get('content-type') || '').includes('text/html');
    if (response.ok && isHtml) await shell.put('/index.html', response.clone());
    return response;
  });
  event.waitUntil(network.catch(() => undefined));
  try {
    return await withTimeout(network, NAVIGATION_TIMEOUT_MS);
  } catch {
    const cached = await shell.match('/index.html');
    return cached || network;
  }
}

async function networkFirstApi(event, request) {
  const cache = await caches.open(API_CACHE);
  const key = new URL(request.url).pathname;
  const network = fetch(request).then(async (response) => {
    if (response.ok) {
      await cache.put(key, await stampCachedAt(response.clone()));
    } else if (response.status === 401 || response.status === 403) {
      // Токен больше не действует — чужие или устаревшие данные показывать нельзя.
      await cache.delete(key);
    }
    return response;
  });
  // Если ответили из кеша по таймауту, сеть всё равно обновит кеш в фоне.
  event.waitUntil(network.catch(() => undefined));
  try {
    return await withTimeout(network, API_TIMEOUT_MS);
  } catch {
    const cached = await cache.match(key, { ignoreVary: true });
    if (cached) return cached;
    try {
      return await network;
    } catch {
      return Response.error();
    }
  }
}

async function stampCachedAt(response) {
  const headers = new Headers(response.headers);
  headers.set(CACHED_AT_HEADER, String(Date.now()));
  const body = await response.blob();
  return new Response(body, { status: response.status, statusText: response.statusText, headers });
}

function withTimeout(promise, ms) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('timeout')), ms);
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error) => {
        clearTimeout(timer);
        reject(error);
      },
    );
  });
}
