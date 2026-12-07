import { endpoints } from '@tz/shared';
import { afterEach, describe, expect, expectTypeOf, it, vi } from 'vitest';
import { api, ApiError, createApiClient, serializeQuery, type ApiArgs } from './api';

afterEach(() => {
  vi.unstubAllGlobals();
});

function stubFetch(status: number, body: unknown, headers: Record<string, string> = {}) {
  const fetchMock = vi.fn(async () => new Response(body === undefined ? '' : JSON.stringify(body), { status, headers }));
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

describe('serializeQuery', () => {
  it('пропускает пустые значения и кодирует остальные', () => {
    expect(serializeQuery(undefined)).toBe('');
    expect(serializeQuery({ date: '2026-11-29', materialId: 'limestone', supplierId: undefined, lat: 50.02 })).toBe(
      '?date=2026-11-29&materialId=limestone&lat=50.02',
    );
    expect(serializeQuery({ status: '', flag: false, ids: ['a', 'b'] })).toBe('?flag=false&ids=a&ids=b');
  });
});

describe('api()', () => {
  it('подставляет параметры пути, тело и токен', async () => {
    const fetchMock = stubFetch(200, { ok: true });
    await api(endpoints.driverReadNotifications, { body: { ids: ['n1'] }, token: 'tok' });
    await api(endpoints.visitMove, { params: { id: 'v 1' }, body: { slotStart: 1 } });
    const [firstUrl, firstInit] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(firstUrl).toBe('/api/driver/notifications/read');
    expect(firstInit.method).toBe('POST');
    expect(firstInit.body).toBe('{"ids":["n1"]}');
    expect(new Headers(firstInit.headers).get('Authorization')).toBe('Bearer tok');
    expect((fetchMock.mock.calls[1] as unknown as [string])[0]).toBe('/api/visits/v%201/move');
  });

  it('пустое тело для эндпоинтов без обязательных полей', async () => {
    const fetchMock = stubFetch(200, {});
    await api(endpoints.driverDepart, { params: { id: 'v1' } });
    expect((fetchMock.mock.calls[0] as unknown as [string, RequestInit])[1].body).toBe('{}');
  });

  it('превращает ответ сервера с ошибкой в ApiError с кодом', async () => {
    stubFetch(409, { error: { code: 'slot_full', message: 'Окно заполнено' } });
    const error = await api(endpoints.bootstrap).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({ code: 'slot_full', status: 409, message: 'Окно заполнено', isClientError: true });
  });

  it('без тела ошибки — код по HTTP-статусу; сетевой сбой — network', async () => {
    stubFetch(404, undefined);
    await expect(api(endpoints.bootstrap)).rejects.toMatchObject({ code: 'not_found', status: 404 });
    vi.stubGlobal('fetch', vi.fn(async () => Promise.reject(new TypeError('Failed to fetch'))));
    await expect(api(endpoints.bootstrap)).rejects.toMatchObject({ code: 'network', status: 0 });
  });

  it('сообщает, что ответ взят из офлайн-кеша', async () => {
    stubFetch(200, {}, { 'X-TZ-Cached-At': '1700000000000' });
    const onMeta = vi.fn();
    await api(endpoints.bootstrap, { onMeta });
    expect(onMeta).toHaveBeenCalledWith({ status: 200, cachedAt: 1_700_000_000_000 });
  });

  it('клиент зоны авторизации стирает токен, который сервер отверг', async () => {
    stubFetch(401, { error: { code: 'unauthorized', message: 'expired' } });
    const onUnauthorized = vi.fn();
    const client = createApiClient({ getToken: () => 'old', onUnauthorized });
    await expect(client(endpoints.me)).rejects.toMatchObject({ code: 'unauthorized' });
    expect(onUnauthorized).toHaveBeenCalledWith('old');
  });
});

describe('типы вызова', () => {
  it('параметры пути и обязательное тело — обязательны, необязательное — нет', () => {
    expectTypeOf<ApiArgs<typeof endpoints.bootstrap>['length']>().toEqualTypeOf<0 | 1>();
    // Обязательный аргумент: без params / body вызов не компилируется.
    expectTypeOf<ApiArgs<typeof endpoints.driverDepart>['length']>().toEqualTypeOf<1>();
    expectTypeOf<ApiArgs<typeof endpoints.authStaff>['length']>().toEqualTypeOf<1>();
    expectTypeOf<ApiArgs<typeof endpoints.driverNotifications>['length']>().toEqualTypeOf<0 | 1>();
  });
});
