/**
 * Раздача веб-клиента и офлайн-подложки карты: Range-запросы к region.pmtiles (их делает
 * протокол pmtiles в MapLibre), типы .pmtiles/.pbf, кеш на сутки, без сжатия на лету,
 * честный 404 для отсутствующих файлов карты вместо index.html.
 */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import Fastify, { type FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { mapContentType, registerWebClient } from '../../src/api/static';

const dist = mkdtempSync(join(tmpdir(), 'tz-web-'));
const PMTILES_SIZE = 4096;
let app: FastifyInstance;

beforeAll(async () => {
  mkdirSync(join(dist, 'assets'), { recursive: true });
  mkdirSync(join(dist, 'map', 'fonts', 'Noto Sans Regular'), { recursive: true });
  writeFileSync(join(dist, 'index.html'), '<!doctype html><title>Тура Жол</title>');
  writeFileSync(join(dist, 'sw.js'), 'self.addEventListener("fetch", () => {});');
  writeFileSync(join(dist, 'assets', 'app-1234.js'), 'console.log(1);');
  writeFileSync(join(dist, 'map', 'region.pmtiles'), Buffer.from(Array.from({ length: PMTILES_SIZE }, (_, i) => i % 256)));
  writeFileSync(join(dist, 'map', 'fonts', 'Noto Sans Regular', '0-255.pbf'), Buffer.from([0x0a, 0x10, 0x20]));
  app = Fastify({ logger: false });
  await registerWebClient(app, dist);
});

afterAll(async () => {
  await app.close();
  rmSync(dist, { recursive: true, force: true });
});

describe('подложка карты /map', () => {
  it('region.pmtiles: Range → 206 с нужным куском, octet-stream, кеш на сутки, без сжатия', async () => {
    const res = await app.inject({
      method: 'GET',
      url: '/map/region.pmtiles',
      headers: { range: 'bytes=0-99', 'accept-encoding': 'gzip, br' },
    });
    expect(res.statusCode).toBe(206);
    expect(res.headers['content-range']).toBe(`bytes 0-99/${PMTILES_SIZE}`);
    expect(res.headers['content-length']).toBe('100');
    expect(res.headers['accept-ranges']).toBe('bytes');
    expect(res.headers['content-type']).toBe('application/octet-stream');
    expect(res.headers['cache-control']).toBe('public, max-age=86400');
    expect(res.headers['content-encoding']).toBeUndefined();
    expect([...res.rawPayload.subarray(0, 3)]).toEqual([0, 1, 2]);
  });

  it('Range из середины файла и целый файл без Range', async () => {
    const tail = await app.inject({ method: 'GET', url: '/map/region.pmtiles', headers: { range: 'bytes=4000-4095' } });
    expect(tail.statusCode).toBe(206);
    expect(tail.rawPayload[0]).toBe(4000 % 256);
    const whole = await app.inject({ method: 'GET', url: '/map/region.pmtiles' });
    expect(whole.statusCode).toBe(200);
    expect(whole.rawPayload.length).toBe(PMTILES_SIZE);
  });

  it('шрифт .pbf (путь с пробелами): application/x-protobuf, кеш на сутки, без сжатия', async () => {
    const res = await app.inject({
      method: 'GET',
      url: '/map/fonts/Noto%20Sans%20Regular/0-255.pbf',
      headers: { 'accept-encoding': 'gzip' },
    });
    expect(res.statusCode).toBe(200);
    expect(res.headers['content-type']).toBe('application/x-protobuf');
    expect(res.headers['cache-control']).toBe('public, max-age=86400');
    expect(res.headers['content-encoding']).toBeUndefined();
    expect([...res.rawPayload]).toEqual([0x0a, 0x10, 0x20]);
  });

  it('нет файла карты — 404, а не index.html (иначе MapLibre разбирает HTML как тайл)', async () => {
    const res = await app.inject({ method: 'GET', url: '/map/fonts/Noto%20Sans%20Regular/65280-65535.pbf' });
    expect(res.statusCode).toBe(404);
    expect(res.headers['content-type']).toMatch(/json/);
  });

  it('типы файлов подложки заданы явно', () => {
    expect(mapContentType('region.pmtiles')).toBe('application/octet-stream');
    expect(mapContentType('0-255.PBF')).toBe('application/x-protobuf');
    expect(mapContentType('light@2x.json')).toBe('application/json; charset=utf-8');
    expect(mapContentType('light@2x.png')).toBe('image/png');
  });
});

describe('веб-клиент', () => {
  it('index.html и sw.js не кешируются, неизвестный путь SPA отдаёт index.html', async () => {
    const index = await app.inject({ method: 'GET', url: '/' });
    expect(index.statusCode).toBe(200);
    expect(index.headers['cache-control']).toBe('no-cache');
    const sw = await app.inject({ method: 'GET', url: '/sw.js' });
    expect(sw.headers['cache-control']).toBe('no-cache');
    const spa = await app.inject({ method: 'GET', url: '/dispatcher' });
    expect(spa.statusCode).toBe(200);
    expect(spa.body).toContain('Тура Жол');
  });

  it('отсутствующий файл сборки — 404, API — 404 в формате контракта', async () => {
    expect((await app.inject({ method: 'GET', url: '/assets/missing-0000.js' })).statusCode).toBe(404);
    const api = await app.inject({ method: 'GET', url: '/api/nope' });
    expect(api.statusCode).toBe(404);
    expect(JSON.parse(api.body)).toHaveProperty('error.code');
  });
});
