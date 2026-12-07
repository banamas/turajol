/**
 * Взведённые сбои пульта: по каким датчикам видно, что сбой сработал, и кого из ждущих он закрывает.
 */
import type { GateStateDTO, ScaleStateDTO } from '@tz/shared';
import { describe, expect, it } from 'vitest';
import { gateFaultHit, matchWatch, sameHit, scaleFaultHit, type ArmedWatch } from './armedFaults';

function scale(patch: Partial<ScaleStateDTO> = {}): ScaleStateDTO {
  return {
    id: 'wb1',
    name: { ru: 'Весовая №1', kk: 'Таразы №1', en: 'Weighbridge 1' },
    kg: 31_000,
    stable: false,
    online: true,
    visitId: 'v1',
    plate: '347KTX02',
    step: 'first',
    updatedAt: 0,
    sensors: null,
    captureBlock: 'beam_blocked',
    ...patch,
  };
}

function gate(
  sensors: Partial<GateStateDTO['sensors']> = {},
  plate: string | null = '512KMH09',
): GateStateDTO {
  return {
    gateId: 'g1',
    name: { ru: 'КПП', kk: 'Өткізу пункті', en: 'Gate' },
    barrier: 'open',
    lastRead: plate === null ? null : ({ plate } as GateStateDTO['lastRead']),
    currentVisitId: null,
    sensors: {
      loopOccupied: false,
      irBeamBlocked: true,
      trafficLight: 'red',
      controllerOnline: true,
      ...sensors,
    },
  };
}

describe('armedFaults', () => {
  it('колесо на краю: машина на весах, вес не пишется из-за луча — номер и весы', () => {
    expect(scaleFaultHit(scale())).toEqual({ place: 'scale', placeId: 'wb1', plate: '347KTX02' });
    expect(scaleFaultHit(scale({ captureBlock: 'not_stable' }))).toBeNull();
    expect(scaleFaultHit(scale({ captureBlock: 'offline' }))).toBeNull();
    expect(scaleFaultHit(scale({ plate: null }))).toBeNull();
  });

  it('препятствие: луч перекрыт без машины на петле — машина, для которой подняли стрелу', () => {
    expect(gateFaultHit(gate())).toEqual({ place: 'gate', placeId: 'g1', plate: '512KMH09' });
    expect(gateFaultHit(gate({}, null))?.plate).toBeNull();
    // Машина проезжает под стрелой (петля занята) — не препятствие.
    expect(gateFaultHit(gate({ loopOccupied: true }))).toBeNull();
    expect(gateFaultHit(gate({ irBeamBlocked: false }))).toBeNull();
    // Без связи с контроллером датчикам не верим.
    expect(gateFaultHit(gate({ controllerOnline: false }))).toBeNull();
  });

  it('другая машина на тех же весах — подтверждение заново', () => {
    const hit = scaleFaultHit(scale());
    expect(sameHit(hit, scaleFaultHit(scale()))).toBe(true);
    expect(sameHit(hit, scaleFaultHit(scale({ plate: '718HPX14' })))).toBe(false);
    expect(sameHit(hit, null)).toBe(false);
  });

  it('сбой закрывает самое раннее живое ожидание того же места', () => {
    const watches: ArmedWatch[] = [
      { id: 1, place: 'gate', until: 10_000 },
      { id: 2, place: 'scale', until: 500 },
      { id: 3, place: 'scale', until: 10_000 },
    ];
    const hit = { place: 'scale' as const, placeId: 'wb2', plate: '347KTX02' };
    expect(matchWatch(watches, hit, 1_000)?.id).toBe(3);
    expect(matchWatch(watches, hit, 100)?.id).toBe(2);
    expect(matchWatch(watches, hit, 20_000)).toBeNull();
  });
});
