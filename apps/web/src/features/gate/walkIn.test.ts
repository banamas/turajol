import { endpoints, type Endpoint } from '@tz/shared';
import { describe, expect, it } from 'vitest';
import { ApiError, type ApiCaller } from '@/lib/api';
import { linkReadToWalkIn } from './walkIn';

/** Поддельный API: запоминает вызовы и отвечает заданным исходом. */
function fakeApi(outcome: () => Promise<never>) {
  const calls: Array<{ endpoint: Endpoint; options: unknown }> = [];
  const api: ApiCaller = (endpoint, ...args) => {
    calls.push({ endpoint, options: args[0] });
    return outcome();
  };
  return { api, calls };
}

describe('linkReadToWalkIn', () => {
  it('подтверждает чтение камеры для созданного визита', async () => {
    // Ответ сервера функции не нужен — важен только успех.
    const { api, calls } = fakeApi(() => Promise.resolve(undefined as never));
    await expect(linkReadToWalkIn(api, 'gate1', 'read_1', 'vis_1')).resolves.toBeNull();
    expect(calls).toEqual([
      {
        endpoint: endpoints.gateConfirm,
        options: { params: { id: 'gate1' }, body: { readId: 'read_1', visitId: 'vis_1', action: 'open' } },
      },
    ]);
  });

  it('конфликт «машина уже на территории» — не ошибка: оформление уже открыло шлагбаум', async () => {
    const { api } = fakeApi(() => Promise.reject(new ApiError('conflict', 409, 'already on site')));
    await expect(linkReadToWalkIn(api, 'gate1', 'read_1', 'vis_1')).resolves.toBeNull();
  });

  it('прочие ошибки API возвращает, а не бросает: визит уже создан, повтор формы невозможен', async () => {
    const network = new ApiError('network', 0, 'offline');
    const { api } = fakeApi(() => Promise.reject(network));
    await expect(linkReadToWalkIn(api, 'gate1', 'read_1', 'vis_1')).resolves.toBe(network);
  });

  it('не-API исключение (ошибка в коде) пробрасывает', async () => {
    const { api } = fakeApi(() => Promise.reject(new TypeError('boom')));
    await expect(linkReadToWalkIn(api, 'gate1', 'read_1', 'vis_1')).rejects.toThrow(TypeError);
  });
});
