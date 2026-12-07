import { afterEach, describe, expect, it } from 'vitest';
import { departuresActions, departuresStore, rememberedDeparture } from './departures';

const SLOT = Date.UTC(2026, 10, 29, 4, 0);
const MIN = 60_000;

describe('время выезда, обещанное при записи', () => {
  afterEach(() => departuresActions.clear());

  it('билет берёт то же время, что было на карточке окна, даже если сервер потом назовёт другое', () => {
    departuresActions.remember('vis_1', SLOT, SLOT - 30 * MIN);
    expect(rememberedDeparture(departuresStore.getState(), 'vis_1', SLOT)).toBe(SLOT - 30 * MIN);
  });

  it('новое окно того же рейса — своё время; без окна — ничего', () => {
    departuresActions.remember('vis_1', SLOT, SLOT - 30 * MIN);
    const state = departuresStore.getState();
    expect(rememberedDeparture(state, 'vis_1', SLOT + 60 * MIN)).toBeNull();
    expect(rememberedDeparture(state, 'vis_2', SLOT)).toBeNull();
    expect(rememberedDeparture(state, 'vis_1', null)).toBeNull();
  });

  it('помнит только последние рейсы', () => {
    for (let i = 0; i < 25; i += 1) departuresActions.remember(`vis_${i}`, SLOT, SLOT - i * MIN);
    const state = departuresStore.getState();
    expect(state.entries).toHaveLength(20);
    expect(rememberedDeparture(state, 'vis_0', SLOT)).toBeNull();
    expect(rememberedDeparture(state, 'vis_24', SLOT)).toBe(SLOT - 24 * MIN);
  });
});
