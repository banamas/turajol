/**
 * Раздача собранного веб-клиента (apps/web/dist) самим сервером: на заводе и на демо-стенде
 * не нужен отдельный веб-сервер. SPA: неизвестный не-API путь отдаёт index.html.
 *
 * Офлайн-подложка карты (/map/*: region.pmtiles, шрифты .pbf, спрайты) раздаётся отдельно:
 *  - region.pmtiles MapLibre читает кусками (HTTP Range, ответ 206) — файл целиком не качается;
 *  - типы заданы явно (application/octet-stream, application/x-protobuf): таблица MIME их не знает;
 *  - кеш на сутки: подложка меняется только с обновлением сервера;
 *  - без сжатия на лету: .pbf и тайлы уже сжаты, а gzip поверх Range ломает смещения.
 */
import { existsSync } from 'node:fs';
import { extname, join } from 'node:path';
import fastifyStatic from '@fastify/static';
import type { FastifyInstance } from 'fastify';
import { apiNotFound } from './errors';

/** Каталог подложки карты внутри сборки веба и его URL. */
const MAP_DIR = 'map';
const MAP_PREFIX = '/map/';
/** Кеш подложки карты: сутки. */
const MAP_CACHE_CONTROL = 'public, max-age=86400';

/** Типы файлов подложки — явно, чтобы не зависеть от таблицы MIME (у неё нет .pmtiles и .pbf). */
const MAP_CONTENT_TYPES: Readonly<Record<string, string>> = {
  '.pmtiles': 'application/octet-stream',
  '.pbf': 'application/x-protobuf',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.txt': 'text/plain; charset=utf-8',
};

export function mapContentType(path: string): string {
  return MAP_CONTENT_TYPES[extname(path).toLowerCase()] ?? 'application/octet-stream';
}

/** Каталог сайта проекта внутри сборки веба. */
const SITE_DIR = 'site';

/** Пути, для которых index.html вместо файла — ошибка: отвечаем честным 404. */
const FILE_PREFIXES = [MAP_PREFIX, '/assets/', '/site/'];

/** Возвращает true, если клиент найден и подключён. */
export async function registerWebClient(app: FastifyInstance, webDist: string | null): Promise<boolean> {
  const enabled = webDist !== null && existsSync(join(webDist, 'index.html'));
  if (enabled) {
    await app.register(fastifyStatic, {
      root: webDist,
      // index.html и сервис-воркер не кешируем: после обновления водитель сразу получает новую версию.
      // Cache-Control ставим сами (cacheControl: false): иначе заголовок библиотеки перекроет наш.
      cacheControl: false,
      setHeaders: (res, path) => {
        const noCache = path.endsWith('index.html') || path.endsWith('sw.js');
        res.setHeader('Cache-Control', noCache ? 'no-cache' : 'public, max-age=0');
      },
    });
    await registerMapTiles(app, join(webDist, MAP_DIR));
    // Сайт проекта для заводов и инвесторов лежит в /site/ (index.html + картинки).
    // Без слеша относительные ссылки сайта сломаются, а SPA перехватила бы путь — перенаправляем.
    if (existsSync(join(webDist, SITE_DIR, 'index.html'))) {
      app.get('/site', (_request, reply) => reply.redirect('/site/'));
    }
  }
  app.setNotFoundHandler((request, reply) => {
    const isApi = request.url === '/api' || request.url.startsWith('/api/');
    const isFile = FILE_PREFIXES.some((prefix) => request.url.startsWith(prefix));
    if (enabled && request.method === 'GET' && !isApi && !isFile) return reply.type('text/html').sendFile('index.html');
    return reply.status(404).send(apiNotFound(request.url));
  });
  return enabled;
}

/** Подложка карты: Range (по умолчанию в @fastify/send), явные типы, кеш на сутки. */
async function registerMapTiles(app: FastifyInstance, root: string): Promise<void> {
  if (!existsSync(root)) return;
  await app.register(fastifyStatic, {
    root,
    prefix: MAP_PREFIX,
    decorateReply: false,
    acceptRanges: true,
    // Тип и кеш задаём сами: библиотека не должна подставлять свои значения поверх.
    contentType: false,
    cacheControl: false,
    preCompressed: false,
    setHeaders: (res, path) => {
      res.setHeader('Content-Type', mapContentType(path));
      res.setHeader('Cache-Control', MAP_CACHE_CONTROL);
    },
  });
}
