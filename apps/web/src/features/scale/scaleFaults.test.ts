/**
 * Неисправности весов простыми словами: куда сдвинуться водителю, когда луч — это «колесо на краю»,
 * и какие тревоги относятся к этим весам.
 */
import type { AlertDTO, ScaleSensorsDTO, ScaleStateDTO } from '@tz/shared';
import { describe, expect, it } from 'vitest';
import { manualButtonBlocked, manualCaptureRules } from './manualCapture';
import { beamBlockedUnderLoad, edgeMove } from './usePlatformEdge';
import { concernsScale, latestScaleAlert } from './useScaleAlerts';

const SENSORS: ScaleSensorsDTO = {
  cellsKg: [0, 0, 0, 0, 0, 0],
  entryBeamBlocked: false,
  exitBeamBlocked: false,
  lightEntry: 'red',
  lightExit: 'red',
  terminalStable: false,
  zeroOk: true,
  link: 'ok',
};

function state(patch: Partial<ScaleStateDTO>): ScaleStateDTO {
  return {
    id: 'wb1',
    name: { ru: 'Весы №1', kk: 'Таразы №1', en: 'Weighbridge 1' },
    kg: 29_780,
    stable: false,
    online: true,
    visitId: 'v1',
    plate: '245KZA02',
    step: 'first',
    updatedAt: 0,
    sensors: SENSORS,
    captureBlock: 'beam_blocked',
    ...patch,
  };
}

function alert(
  id: string,
  type: AlertDTO['type'],
  scaleId: string,
  at: number,
  status: AlertDTO['status'] = 'open',
): AlertDTO {
  return {
    id,
    at,
    type,
    severity: 'warning',
    status,
    visitId: null,
    plate: null,
    materialId: null,
    supplierId: null,
    params: { scaleId },
    ackBy: null,
    ackAt: null,
  };
}

describe('edgeMove', () => {
  it('луч въезда — задние колёса не заехали: вперёд; луч выезда — назад', () => {
    expect(edgeMove({ ...SENSORS, entryBeamBlocked: true })).toBe('forward');
    expect(edgeMove({ ...SENSORS, exitBeamBlocked: true })).toBe('back');
  });

  it('оба луча или ни одного, датчиков нет — направление неизвестно', () => {
    expect(edgeMove({ ...SENSORS, entryBeamBlocked: true, exitBeamBlocked: true })).toBeNull();
    expect(edgeMove(SENSORS)).toBeNull();
    expect(edgeMove(null)).toBeNull();
  });
});

describe('beamBlockedUnderLoad', () => {
  it('луч перекрыт под машиной — да; на пустых весах или без связи — нет', () => {
    expect(beamBlockedUnderLoad(state({}))).toBe(true);
    expect(beamBlockedUnderLoad(state({ kg: 300 }))).toBe(false);
    expect(beamBlockedUnderLoad(state({ online: false }))).toBe(false);
    expect(beamBlockedUnderLoad(state({ captureBlock: 'not_stable' }))).toBe(false);
  });
});

describe('latestScaleAlert', () => {
  it('берёт свежую тревогу нужного типа именно по этим весам', () => {
    const alerts = [
      alert('a', 'platform_beam', 'wb1', 100),
      alert('b', 'platform_beam', 'wb1', 300),
      alert('c', 'platform_beam', 'wb2', 500),
      alert('d', 'scale_offline', 'wb1', 600),
      alert('e', 'platform_beam', 'wb1', 900, 'resolved'),
    ];
    expect(latestScaleAlert(alerts, 'wb1', 'platform_beam')?.id).toBe('b');
    expect(latestScaleAlert(alerts, 'wb1', 'scale_offline')?.id).toBe('d');
    expect(latestScaleAlert(alerts, 'wb3', 'platform_beam')).toBeNull();
  });
});

describe('concernsScale — какое событие alert перечитывает состояние весов', () => {
  it('только тревоги весов и только по этим весам', () => {
    expect(concernsScale(alert('a', 'scale_offline', 'wb1', 1), 'wb1')).toBe(true);
    expect(concernsScale(alert('b', 'platform_beam', 'wb1', 1, 'resolved'), 'wb1')).toBe(true);
    expect(concernsScale(alert('c', 'scale_offline', 'wb2', 1), 'wb1')).toBe(false);
    expect(concernsScale(alert('d', 'manual_weight', 'wb1', 1), 'wb1')).toBe(false);
  });
});

describe('ручная запись веса', () => {
  it('обычный случай — можно и показание, и число; предупреждение о тревоге диспетчеру', () => {
    expect(manualCaptureRules(null, false)).toEqual({ live: true, typed: true, note: 'warning' });
    expect(manualCaptureRules('not_stable', false)).toEqual({ live: true, typed: true, note: 'warning' });
  });

  it('колесо на краю — нельзя ничего: вес был бы занижен', () => {
    expect(manualCaptureRules('beam_blocked', false)).toEqual({
      live: false,
      typed: false,
      note: 'edgeBlocked',
    });
    expect(manualButtonBlocked('edge', false)).toBe(true);
  });

  it('луч завис дольше 2 мин — можно только введённое число, показание табло по-прежнему нельзя', () => {
    expect(manualCaptureRules('beam_blocked', true)).toEqual({ live: false, typed: true, note: 'beamStuck' });
    expect(manualButtonBlocked('edge', true)).toBe(false);
  });

  it('кнопка выключена только при «колесо на краю»', () => {
    expect(manualButtonBlocked('stalled', false)).toBe(false);
    expect(manualButtonBlocked('offline', false)).toBe(false);
  });
});
