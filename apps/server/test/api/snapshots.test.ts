/**
 * Снимки ANPR-камер по HTTP: вебхук с кадром → GET /api/snapshots/<readId>.jpg.
 * Доступ — охрана КПП, весовщик и диспетчерская (SNAPSHOT_ROLES; токен в заголовке или ?token= —
 * <img> заголовков не шлёт), правильный Content-Type, никаких путей за пределами папки снимков.
 */
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { ApiErrorBody, snapshotPath, snapshotReadId, snapshotSrc, type PlateReadDTO } from '@tz/shared';
import { buildApp, type App } from '../../src/app';
import { createHarness, type Harness } from '../services/harness';
import { tinyJpeg, tinyPng } from '../services/images';

let h: Harness;
let app: App;
let dir: string;

beforeEach(async () => {
  dir = mkdtempSync(join(tmpdir(), 'tz-snapshots-api-'));
  h = createHarness({ snapshotDir: join(dir, 'snapshots') });
  app = await buildApp({
    services: h.services,
    bus: h.bus,
    config: { demo: true, hardwareKey: '', webDist: null, cors: false },
    logger: false,
    validateResponses: true,
  });
});

afterEach(async () => {
  await app.server.close();
  h.close();
  rmSync(dir, { recursive: true, force: true });
});

async function staffToken(role: 'dispatcher' | 'gate' | 'scale' | 'manager' | 'admin'): Promise<string> {
  const res = await app.server.inject({ method: 'POST', url: '/api/auth/staff', payload: { role } });
  return (res.json() as { token: string }).token;
}

async function driverToken(phone: string): Promise<string> {
  const req = await app.server.inject({ method: 'POST', url: '/api/auth/driver/request-code', payload: { phone } });
  const code = (req.json() as { demoCode: string }).demoCode;
  const res = await app.server.inject({
    method: 'POST',
    url: '/api/auth/driver/verify',
    payload: { phone, code, name: 'Жюри', lang: 'ru' },
  });
  return (res.json() as { token: string }).token;
}

async function anpr(image: Buffer, extra: Record<string, unknown> = {}): Promise<PlateReadDTO> {
  const res = await app.server.inject({
    method: 'POST',
    url: '/api/hw/anpr',
    payload: { cameraId: 'cam_gate1', plate: '999ZZZ09', confidence: 0.91, imageBase64: image.toString('base64'), ...extra },
  });
  expect(res.statusCode, res.body).toBe(200);
  return (res.json() as { read: PlateReadDTO }).read;
}

const get = (url: string, token?: string) =>
  app.server.inject({ method: 'GET', url, headers: token ? { authorization: `Bearer ${token}` } : {} });

describe('GET /api/snapshots/:readId.jpg', () => {
  it('кадр из вебхука доступен охране (через ?token=) и диспетчеру, с типом по содержимому', async () => {
    const jpeg = tinyJpeg(1920, 1080);
    const quad = [[800, 630], [930, 632], [929, 666], [799, 664]];
    const read = await anpr(jpeg, { plateQuad: quad });
    expect(read.snapshot).toEqual({
      kind: 'url',
      url: `/api/snapshots/${read.id}.jpg`,
      width: 1920,
      height: 1080,
      plateQuad: quad,
    });
    const url = read.snapshot!.kind === 'url' ? read.snapshot!.url : '';

    const gate = await staffToken('gate');
    const viaQuery = await app.server.inject({ method: 'GET', url: `${url}?token=${gate}` });
    expect(viaQuery.statusCode).toBe(200);
    expect(viaQuery.headers['content-type']).toBe('image/jpeg');
    expect(viaQuery.headers['x-content-type-options']).toBe('nosniff');
    expect(viaQuery.rawPayload.equals(jpeg)).toBe(true);

    const viaHeader = await get(url, await staffToken('dispatcher'));
    expect(viaHeader.statusCode).toBe(200);

    // Кадр виден и в последнем распознавании КПП.
    const overview = await get('/api/gates/gate1', gate);
    expect((overview.json() as { state: { lastRead: PlateReadDTO } }).state.lastRead.snapshot).toEqual(read.snapshot);
  });

  it('PNG отдаётся как image/png', async () => {
    const read = await anpr(tinyPng(800, 600));
    const res = await get(`/api/snapshots/${read.id}.jpg`, await staffToken('admin'));
    expect(res.statusCode).toBe(200);
    expect(res.headers['content-type']).toBe('image/png');
  });

  it('без входа — 401, водитель — 403, неверный токен — 401', async () => {
    const read = await anpr(tinyJpeg(640, 480));
    const url = `/api/snapshots/${read.id}.jpg`;
    const code = (res: { body: string }) => ApiErrorBody.parse(JSON.parse(res.body)).error.code;

    const anonymous = await get(url);
    expect([anonymous.statusCode, code(anonymous)]).toEqual([401, 'unauthorized']);
    expect((await get(url, await driverToken('+77015550777'))).statusCode).toBe(403);
    expect((await app.server.inject({ method: 'GET', url: `${url}?token=forged.token` })).statusCode).toBe(401);
  });

  it('весовщик видит кадр машины на платформе: путь и ?token= — общими помощниками @tz/shared', async () => {
    const read = await anpr(tinyJpeg(640, 480));
    expect(read.snapshot).toMatchObject({ kind: 'url', url: snapshotPath(read.id) });
    const url = snapshotSrc(snapshotPath(read.id), await staffToken('scale'));
    expect(url).toMatch(/\?token=/);
    const res = await app.server.inject({ method: 'GET', url });
    expect(res.statusCode).toBe(200);
    expect(res.headers['content-type']).toBe('image/jpeg');
  });

  it('помощники пути: имя файла — строго id распознавания, чужие ссылки камер не трогаем', () => {
    expect(snapshotReadId('pr_abc-1.jpg')).toBe('pr_abc-1');
    for (const bad of ['../secret.jpg', 'pr_abc.png', 'pr abc.jpg', '.jpg', '..%2Fsecret.jpg']) {
      expect(snapshotReadId(bad), bad).toBeNull();
    }
    expect(() => snapshotPath('../etc')).toThrow();
    expect(snapshotSrc('http://cam.local/1.jpg', 'tok')).toBe('http://cam.local/1.jpg');
    expect(snapshotSrc('/api/snapshots/pr_1.jpg', null)).toBe('/api/snapshots/pr_1.jpg');
    expect(snapshotSrc('/api/snapshots/pr_1.jpg', 'a b')).toBe('/api/snapshots/pr_1.jpg?token=a%20b');
  });

  it('пути за пределы папки снимков и чужие имена — 404', async () => {
    writeFileSync(join(dir, 'secret.jpg'), tinyJpeg(10, 10));
    writeFileSync(join(dir, 'snapshots-other.jpg'), tinyJpeg(10, 10));
    await anpr(tinyJpeg(640, 480)); // папка снимков существует
    const token = await staffToken('gate');
    for (const name of [
      '..%2Fsecret.jpg',
      '%2E%2E%2Fsecret.jpg',
      '..%5Csecret.jpg',
      'secret',
      '..%2F..%2Fsnapshots-other.jpg',
      'pr_unknown00001.jpg',
      'pr_x.png',
      '%00.jpg',
    ]) {
      const res = await get(`/api/snapshots/${name}`, token);
      expect(res.statusCode, name).toBe(404);
    }
    const traversal = await get('/api/snapshots/../secret.jpg', token);
    expect(traversal.statusCode).toBe(404);
  });

  it('кадр Full HD/4K до 3 МБ проходит (тело ~3,4 МБ — больше стандартного 1 МБ), больше 3 МБ — 400 с понятной причиной', async () => {
    const big = tinyJpeg(3840, 2160, 2_500_000);
    const read = await anpr(big);
    expect(read.snapshot).toMatchObject({ kind: 'url', url: `/api/snapshots/${read.id}.jpg`, width: 3840, height: 2160 });
    const stored = await get(`/api/snapshots/${read.id}.jpg`, await staffToken('gate'));
    expect(stored.statusCode).toBe(200);
    expect(stored.rawPayload.length).toBe(big.length);

    const post = (image: Buffer) =>
      app.server.inject({
        method: 'POST',
        url: '/api/hw/anpr',
        payload: { cameraId: 'cam_gate1', plate: '999ZZZ09', confidence: 0.9, imageBase64: image.toString('base64') },
      });
    for (const bytes of [3 * 1024 * 1024 + 10, 3_200_000 + 200_000]) {
      const res = await post(tinyJpeg(3840, 2160, bytes));
      expect(res.statusCode, `${bytes} B`).toBe(400);
      const error = ApiErrorBody.parse(res.json()).error;
      expect(error.code).toBe('validation');
      expect(JSON.stringify(error), `${bytes} B`).toContain('the limit is 3 MB');
    }
  });

  it('вебхук с битым кадром — 400 validation', async () => {
    const res = await app.server.inject({
      method: 'POST',
      url: '/api/hw/anpr',
      payload: { cameraId: 'cam_gate1', plate: '999ZZZ09', confidence: 0.9, imageBase64: Buffer.from('GIF89a').toString('base64') },
    });
    expect(res.statusCode).toBe(400);
    expect(ApiErrorBody.parse(res.json()).error.code).toBe('validation');
  });
});
