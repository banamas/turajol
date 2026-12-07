import { describe, expect, it } from 'vitest';
import type { Config } from '../../src/config';
import { FixedClock } from '../../src/core/clock';
import { readAdapterEnv } from '../../src/adapters/extra-config';
import { ADAPTER_IDS, createAdapters, SimPlateCamera } from '../../src/adapters';
import { createTestLogger } from './helpers';

function makeConfig(overrides: Partial<Config> = {}): Config {
  return {
    port: 8080,
    host: '127.0.0.1',
    dataDir: './data',
    dbFile: './data/test.db',
    webDist: './web',
    siteFile: '',
    logLevel: 'info',
    demo: true,
    demoSpeed: 10,
    demoStart: '07:40',
    tokenSecret: '',
    hardwareKey: '',
    sms: { driver: 'sim', httpUrl: '', apiKey: '', sender: 'TuraZhol' },
    traffic: { driver: 'sim', apiKey: '' },
    onec: { mode: 'mock', url: '', user: '', password: '', dir: './data/onec' },
    scale: { driver: 'sim', host: '127.0.0.1', port: 1502, unitId: 1, register: 0 },
    ...overrides,
  };
}

describe('createAdapters', () => {
  it('демо: всё симулируется, ручки симулятора доступны', () => {
    const adapters = createAdapters(makeConfig(), new FixedClock(0), createTestLogger(), readAdapterEnv(makeConfig(), {}));
    try {
      expect([...adapters.cameras.keys()]).toEqual([ADAPTER_IDS.camera]);
      expect([...adapters.barriers.keys()]).toEqual([ADAPTER_IDS.gate]);
      expect([...adapters.scales.keys()]).toEqual(['wb1', 'wb2']);
      expect(adapters.sim).not.toBeNull();
      expect(adapters.sim!.camera).toBeInstanceOf(SimPlateCamera);
      expect(adapters.cameras.get('cam_gate1')).toBe(adapters.sim!.camera);
      expect([...adapters.sim!.scales.keys()]).toEqual(['wb1', 'wb2']);
      expect([adapters.sms.kind, adapters.traffic.kind, adapters.onec.mode]).toEqual(['sim', 'sim', 'mock']);
      adapters.connectivity.setOnline(false);
      expect(adapters.sms.channel()).toBe('gsm');
    } finally {
      adapters.stop();
    }
  });

  it('прод: ANPR-вебхук, весы Modbus, без ключа 2GIS — без пробок', () => {
    const config = makeConfig({
      demo: false,
      traffic: { driver: '2gis', apiKey: '' },
      scale: { driver: 'modbus', host: '127.0.0.1', port: 1, unitId: 1, register: 0 },
    });
    const log = createTestLogger();
    const adapters = createAdapters(config, new FixedClock(0), log, readAdapterEnv(config, { MODBUS_STATUS_OFFSET: '2' }));
    try {
      expect(adapters.sim).toBeNull();
      expect(adapters.cameras.get('cam_gate1')!.kind).toBe('http_anpr');
      expect([...adapters.scales.values()].map((s) => s.kind)).toEqual(['modbus_tcp', 'modbus_tcp']);
      expect(adapters.traffic.kind).toBe('none');
      expect(log.entries.some((e) => e.level === 'warn' && e.msg?.includes('TWOGIS_API_KEY'))).toBe(true);
    } finally {
      adapters.stop();
    }
  });

  it('ошибки конфигурации видны сразу при старте', () => {
    const gsm = makeConfig({ sms: { driver: 'gsm', httpUrl: '', apiKey: '', sender: '' } });
    expect(() => createAdapters(gsm, new FixedClock(0), createTestLogger(), readAdapterEnv(gsm, {}))).toThrow(/GSM_MODEM_HOST/);
    expect(() => readAdapterEnv(makeConfig(), { MODBUS_WORD_ORDER: 'middle' })).toThrow(/MODBUS_WORD_ORDER/);
  });
});
