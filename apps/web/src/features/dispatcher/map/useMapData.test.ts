import type { ScaleStateDTO } from '@tz/shared';
import { describe, expect, it } from 'vitest';
import { mapScalesKey } from './useMapData';

const scale = (overrides: Partial<ScaleStateDTO>): ScaleStateDTO => ({
  id: 'wb1',
  name: { ru: 'Весовая №1', kk: '№1 таразы', en: 'Weighbridge 1' },
  kg: 0,
  stable: true,
  online: true,
  visitId: null,
  plate: null,
  step: 'idle',
  updatedAt: 1,
  sensors: null,
  captureBlock: null,
  ...overrides,
});

describe('весы для карты', () => {
  it('тик терминала без изменений для карты — тот же ключ (карта не пересчитывается)', () => {
    const idle = mapScalesKey({ wb1: scale({}) });
    expect(mapScalesKey({ wb1: scale({ updatedAt: 2, stable: false, kg: 40 }) })).toBe(idle);
    const loaded = mapScalesKey({ wb1: scale({ visitId: 'v1', kg: 24_860 }) });
    expect(mapScalesKey({ wb1: scale({ visitId: 'v1', kg: 24_860, updatedAt: 9, stable: false }) })).toBe(loaded);
  });

  it('машина на платформе, её вес и связь — меняют ключ (подпись весовой на карте)', () => {
    const loaded = mapScalesKey({ wb1: scale({ visitId: 'v1', kg: 24_860 }) });
    expect(mapScalesKey({ wb1: scale({}) })).not.toBe(loaded);
    expect(mapScalesKey({ wb1: scale({ visitId: 'v1', kg: 24_900 }) })).not.toBe(loaded);
    expect(mapScalesKey({ wb1: scale({ visitId: 'v1', kg: 24_860, online: false }) })).not.toBe(loaded);
    expect(mapScalesKey({ wb1: undefined })).not.toBe(mapScalesKey({ wb1: scale({}) }));
  });
});
