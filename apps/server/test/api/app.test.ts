/**
 * HTTP-слой: все эндпоинты контракта зарегистрированы, доступ по ролям, ошибки в формате контракта,
 * ответы проходят схемы контракта (validateResponses), SSE отдаёт поток и фильтрует события водителя.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { ServerEvent, VisitDTO } from '@tz/shared';
import { ApiErrorBody, endpoints } from '@tz/shared';
import { canSee } from '../../src/api/sse';
import { buildApp, type App } from '../../src/app';
import { createHarness, type Harness } from '../services/harness';

let h: Harness;
let app: App;

async function build(config: { demo?: boolean; hardwareKey?: string } = {}): Promise<App> {
  return buildApp({
    services: h.services,
    bus: h.bus,
    config: { demo: config.demo ?? true, hardwareKey: config.hardwareKey ?? '', webDist: null, cors: false },
    logger: false,
    validateResponses: true,
  });
}

beforeEach(async () => {
  h = createHarness({ aiMode: 'auto' });
  app = await build();
});

afterEach(async () => {
  await app.server.close();
  h.close();
});

type Method = 'GET' | 'POST' | 'PATCH' | 'DELETE';

async function call(method: Method, url: string, opts: { token?: string; body?: unknown; headers?: Record<string, string> } = {}) {
  const res = await app.server.inject({
    method,
    url,
    headers: { ...(opts.token ? { authorization: `Bearer ${opts.token}` } : {}), ...opts.headers },
    ...(opts.body === undefined ? {} : { payload: opts.body as Record<string, unknown> }),
  });
  return { status: res.statusCode, json: res.body ? (JSON.parse(res.body) as unknown) : null, raw: res };
}

async function staffToken(role: 'dispatcher' | 'gate' | 'scale' | 'manager' | 'admin'): Promise<string> {
  const { json } = await call('POST', '/api/auth/staff', { body: { role } });
  return (json as { token: string }).token;
}

async function driverToken(phone: string): Promise<string> {
  const { json: req } = await call('POST', '/api/auth/driver/request-code', { body: { phone } });
  const code = (req as { demoCode: string }).demoCode;
  const { json } = await call('POST', '/api/auth/driver/verify', { body: { phone, code, name: 'Жюри', lang: 'ru' } });
  return (json as { token: string }).token;
}

function errorCode(json: unknown): string {
  return ApiErrorBody.parse(json).error.code;
}

describe('контракт API', () => {
  it('регистрирует каждый эндпоинт из endpoints', () => {
    for (const [name, e] of Object.entries(endpoints)) {
      expect(app.server.hasRoute({ method: e.method, url: e.path }), name).toBe(true);
    }
  });

  it('доступ: без входа — 401, чужая роль — 403, своя — 200', async () => {
    expect(errorCode((await call('GET', '/api/dashboard/snapshot')).json)).toBe('unauthorized');
    expect(errorCode((await call('GET', '/api/me', { token: 'bad.token' })).json)).toBe('unauthorized');

    const driver = await driverToken('+77015550501');
    const forbidden = await call('GET', '/api/dashboard/snapshot', { token: driver });
    expect(forbidden.status).toBe(403);
    expect(errorCode(forbidden.json)).toBe('forbidden');
    expect((await call('GET', '/api/me', { token: driver })).json).toMatchObject({ kind: 'driver' });

    const gate = await staffToken('gate');
    expect((await call('GET', '/api/gates/gate1', { token: gate })).status).toBe(200);
    expect((await call('GET', '/api/scales/wb1', { token: gate })).status).toBe(403);
    expect((await call('GET', '/api/settings', { token: gate })).status).toBe(403);
    const scale = await staffToken('scale');
    expect((await call('GET', '/api/scales/wb1', { token: scale })).status).toBe(200);
    expect((await call('POST', '/api/driver/visits/x/depart', { token: scale, body: {} })).status).toBe(403);
  });

  it('ошибки проверки — 400 validation в формате контракта', async () => {
    const missing = await call('POST', '/api/auth/driver/request-code', { body: {} });
    expect(missing.status).toBe(400);
    expect(errorCode(missing.json)).toBe('validation');
    expect(errorCode((await call('POST', '/api/auth/driver/request-code', { body: { phone: 'abcdefg' } })).json)).toBe('invalid_phone');

    const dispatcher = await staffToken('dispatcher');
    const badSettings = await call('PATCH', '/api/settings', { token: dispatcher, body: { slotMinutes: 7 } });
    expect(badSettings.status).toBe(400);
    const badJson = await app.server.inject({
      method: 'POST',
      url: '/api/auth/staff',
      headers: { 'content-type': 'application/json' },
      payload: '{not json',
    });
    expect(errorCode(JSON.parse(badJson.body))).toBe('validation');
    const unknown = await call('GET', '/api/nope', { token: dispatcher });
    expect(unknown.status).toBe(404);
    expect(errorCode(unknown.json)).toBe('not_found');
  });

  it('водитель по HTTP: машина → окна → запись → «Опаздываю» → уведомления', async () => {
    const token = await driverToken('+77015550502');
    expect((await call('POST', '/api/driver/vehicles', { token, body: { plate: '347 KTX 02', type: 'dump_truck' } })).status).toBe(200);
    expect(errorCode((await call('POST', '/api/driver/vehicles', { token, body: { plate: '12', type: 'dump_truck' } })).json)).toBe('validation');

    const slots = await call('GET', '/api/slots?date=2026-11-29&materialId=clay&supplierId=sup_clay2', { token });
    const first = (slots.json as { slots: { start: number; available: boolean }[] }).slots.find((s) => s.available)!;
    const booked = await call('POST', '/api/driver/visits', {
      token,
      body: { plate: '347KTX02', materialId: 'clay', supplierId: 'sup_clay2', waybillId: null, slotStart: first.start },
    });
    expect(booked.status).toBe(200);
    const visit = booked.json as VisitDTO;
    const again = await call('POST', '/api/driver/visits', {
      token,
      body: { plate: '347KTX02', materialId: 'clay', supplierId: 'sup_clay2', waybillId: null, slotStart: first.start },
    });
    expect(errorCode(again.json)).toBe('conflict');

    const current = await call('GET', '/api/driver/visits/current', { token });
    expect((current.json as { visit: VisitDTO }).visit.id).toBe(visit.id);
    const delay = await call('POST', `/api/driver/visits/${visit.id}/delay`, { token, body: { minutes: 120 } });
    expect(delay.status).toBe(200);
    expect(await call('POST', `/api/driver/visits/${visit.id}/location`, { token, body: { lat: 50.1, lon: 72.9 } })).toMatchObject({ status: 200 });
    const notes = await call('GET', '/api/driver/notifications', { token });
    const ids = (notes.json as { id: string }[]).map((n) => n.id);
    expect(ids.length).toBeGreaterThan(0);
    expect((await call('POST', '/api/driver/notifications/read', { token, body: { ids } })).json).toEqual({ ok: true });

    const other = await driverToken('+77015550503');
    expect((await call('POST', `/api/driver/visits/${visit.id}/cancel`, { token: other, body: {} })).status).toBe(404);
  });

  it('экраны персонала отвечают по контракту', async () => {
    const t = await staffToken('dispatcher');
    for (const url of [
      '/api/dashboard/snapshot',
      '/api/visits',
      '/api/visits?date=2026-11-28&status=completed',
      '/api/alerts?status=all',
      '/api/ai/decisions',
      '/api/materials/forecast',
      '/api/settings',
      '/api/reports/shift?date=2026-11-28&shiftId=day',
      '/api/integration/status',
      '/api/sms',
      '/api/gates/gate1',
      '/api/scales/wb2',
    ]) {
      const res = await call('GET', url, { token: t });
      expect(res.status, `${url}: ${res.raw.body.slice(0, 300)}`).toBe(200);
    }
    const patched = await call('PATCH', '/api/settings', { token: t, body: { aiMode: 'suggest' } });
    expect(patched.json).toMatchObject({ aiMode: 'suggest', demoMode: true });
    const csv = await app.server.inject({ method: 'GET', url: `/api/reports/shift.csv?date=2026-11-28&token=${t}` });
    expect(csv.headers['content-type']).toContain('text/csv');
    const xml = await app.server.inject({ method: 'GET', url: `/api/integration/1c/weighings?from=2026-11-28&to=2026-11-28&format=xml&token=${t}` });
    expect(xml.statusCode).toBe(200);
    expect(xml.body).toMatch(/^<\?xml version="1.0" encoding="UTF-8"\?>\n<Exchange count="\d+">/);
  });

  it('демо-пульт и вебхуки оборудования', async () => {
    const admin = await staffToken('admin');
    const clock = await call('POST', '/api/demo/clock', { token: admin, body: { speed: 60 } });
    expect(clock.json).toMatchObject({ speed: 60, demo: true });
    expect((await call('POST', '/api/demo/internet', { token: admin, body: { online: false } })).json).toMatchObject({ online: false });
    expect((await call('POST', '/api/demo/scenario', { token: admin, body: { scenario: 'breakdown' } })).json).toEqual({ ok: false, visitId: null, plate: null });
    const sms = await call('POST', '/api/sms/inbound', { body: { phone: '+77015550600', text: 'помощь' } });
    expect((sms.json as { reply: string }).reply).toContain('поломка');
    const anpr = await call('POST', '/api/hw/anpr', { body: { cameraId: 'cam_gate1', plate: '999ZZZ09', confidence: 0.9 } });
    expect(anpr.json).toMatchObject({ read: { decision: 'manual', reason: 'no_booking' } });
    expect((await call('POST', '/api/demo/reset', { token: admin, body: {} })).json).toEqual({ ok: true });
  });

  it('демо-пульт — только с токеном персонала: телефон из зала не сбросит день и не остановит часы', async () => {
    expect(errorCode((await call('POST', '/api/demo/reset', { body: {} })).json)).toBe('unauthorized');
    const driver = await driverToken('+77015550504');
    expect((await call('POST', '/api/demo/clock', { token: driver, body: { speed: 1 } })).status).toBe(403);
    const gate = await staffToken('gate');
    expect((await call('POST', '/api/demo/internet', { token: gate, body: { online: true } })).status).toBe(200);
  });

  it('код входа не виден персоналу в журнале SMS', async () => {
    const phone = '+77015550505';
    const { json } = await call('POST', '/api/auth/driver/request-code', { body: { phone } });
    const code = (json as { demoCode: string }).demoCode;
    const dispatcher = await staffToken('dispatcher');
    const log = await call('GET', `/api/sms?phone=${encodeURIComponent(phone)}`, { token: dispatcher });
    const texts = (log.json as { text: string }[]).map((m) => m.text);
    expect(texts).toHaveLength(1);
    expect(texts[0]).not.toContain(code);
  });

  it('вне демо: пульт закрыт, вебхуки — только с ключом оборудования', async () => {
    await app.server.close();
    app = await build({ demo: false, hardwareKey: 'secret-key' });
    expect(errorCode((await call('POST', '/api/demo/reset', { body: {} })).json)).toBe('demo_only');
    const body = { phone: '+77015550601', text: '?' };
    expect((await call('POST', '/api/sms/inbound', { body })).status).toBe(401);
    expect((await call('POST', '/api/sms/inbound', { body, headers: { 'x-hardware-key': 'secret-key' } })).status).toBe(200);
  });

  it('SSE: поток с часами сразу после подключения', async () => {
    const token = await staffToken('dispatcher');
    const address = await app.server.listen({ port: 0, host: '127.0.0.1' });
    const controller = new AbortController();
    const res = await fetch(`${address}/api/events?token=${token}`, { signal: controller.signal });
    expect(res.headers.get('content-type')).toContain('text/event-stream');
    const reader = res.body!.getReader();
    let text = '';
    while (!text.includes('event: clock')) text += new TextDecoder().decode((await reader.read()).value);
    controller.abort();
    expect(text).toContain('"demo":true');
    expect((await fetch(`${address}/api/events`)).status).toBe(401);
  });
});

describe('фильтр SSE', () => {
  const visitEvent = (driverId: string) => ({ type: 'visit', data: { driverId } }) as unknown as ServerEvent;
  it('водитель видит только свои визиты и уведомления; персонал — всё, кроме уведомлений', () => {
    const driver = { kind: 'driver', driverId: 'd1' } as const;
    const staff = { kind: 'staff', userId: 'u', role: 'dispatcher' } as const;
    expect(canSee(driver, visitEvent('d1'))).toBe(true);
    expect(canSee(driver, visitEvent('d2'))).toBe(false);
    expect(canSee(driver, { type: 'alert', data: {} } as unknown as ServerEvent)).toBe(false);
    expect(canSee(driver, { type: 'reset', data: { at: 1 } })).toBe(true);
    expect(canSee(staff, visitEvent('d2'))).toBe(true);
    expect(canSee(staff, { type: 'notification', data: { driverId: 'd1' } } as unknown as ServerEvent)).toBe(false);
  });

  it('водитель видит живой вес только тех весов, на которых стоит его машина', () => {
    const driver = { kind: 'driver', driverId: 'd1' } as const;
    const scale = (visitId: string | null) => ({ type: 'scale', data: { id: 'wb1', visitId } }) as unknown as ServerEvent;
    const ownerOf = (visitId: string) => (visitId === 'v1' ? 'd1' : visitId === 'v2' ? 'd2' : null);
    expect(canSee(driver, scale('v1'), ownerOf)).toBe(true);
    expect(canSee(driver, scale('v2'), ownerOf)).toBe(false);
    expect(canSee(driver, scale(null), ownerOf)).toBe(false);
    expect(canSee(driver, scale('v1'))).toBe(false);
  });
});
