/**
 * Пульт ведущего: каждый сценарий в одной группе, у каждого есть экран, где жюри видит результат.
 */
import { DEMO_SCENARIOS, LANGS } from '@tz/shared';
import { describe, expect, it } from 'vitest';
import { isTKey, translate } from '@/lib/i18n';
import { armedPlace, SCENARIO_GROUPS, scenarioGroup, scenarioPath } from './scenarioMeta';

const SCALES = { scaleIds: ['wb1', 'wb2'] };

describe('сценарии демо-пульта', () => {
  it('каждый сценарий ровно в одной группе, сбои оборудования — отдельно', () => {
    const listed = SCENARIO_GROUPS.flatMap(({ scenarios }) => scenarios);
    expect([...listed].sort()).toEqual([...DEMO_SCENARIOS].sort());
    expect(SCENARIO_GROUPS.find(({ group }) => group === 'faults')?.scenarios).toEqual([
      'axle_off_platform',
      'scale_link_lost',
      'gate_obstacle',
    ]);
    expect(scenarioGroup('breakdown')).toBe('trips');
  });

  it('сбои открывают экран, где их видно: весы №1, весы машины, КПП', () => {
    expect(scenarioPath('scale_link_lost', SCALES)).toBe('/scale?scale=wb1');
    expect(scenarioPath('axle_off_platform', { ...SCALES, scaleId: 'wb2' })).toBe('/scale?scale=wb2');
    expect(scenarioPath('axle_off_platform', SCALES)).toBe('/scale');
    expect(scenarioPath('gate_obstacle', SCALES)).toBe('/gate');
    expect(scenarioPath('supplier_bias', SCALES)).toBe('/report');
  });

  it('у каждого сценария есть название, что увидит жюри и куда смотреть — на всех языках', () => {
    for (const scenario of DEMO_SCENARIOS) {
      for (const part of ['title', 'description', 'look'] as const) {
        const key = `demo.scenarios.${scenario}.${part}`;
        expect(isTKey(key), key).toBe(true);
        for (const lang of LANGS)
          expect(translate(lang, key as Parameters<typeof translate>[1])).not.toBe(key);
      }
    }
  });

  it('без номера «колесо на краю» и «препятствие» взведены на следующую машину, остальные — нет', () => {
    expect(armedPlace('axle_off_platform', { ok: true, plate: null })).toBe('scale');
    expect(armedPlace('gate_obstacle', { ok: true, plate: null })).toBe('gate');
    // Машина названа — сбой уже у неё, тост с номером как обычно.
    expect(armedPlace('axle_off_platform', { ok: true, plate: '347KTX02' })).toBeNull();
    // Не запустилось — тост «не запустилось», а не «сработает».
    expect(armedPlace('gate_obstacle', { ok: false, plate: null })).toBeNull();
    // Действуют сразу, даже без номера.
    expect(armedPlace('scale_link_lost', { ok: true, plate: null })).toBeNull();
    expect(armedPlace('stock_crisis', { ok: true, plate: null })).toBeNull();
  });
});
