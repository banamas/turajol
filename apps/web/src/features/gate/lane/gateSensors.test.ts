import type { GateSensorsDTO } from '@tz/shared';
import { describe, expect, it } from 'vitest';
import { beamWithoutTruck, laneClearOfTruck, laneFault, readGateSensors } from './gateSensors';

const IDLE: GateSensorsDTO = {
  loopOccupied: false,
  irBeamBlocked: false,
  trafficLight: 'red',
  controllerOnline: true,
};

function byId(sensors: GateSensorsDTO | null, barrier: 'closed' | 'open' | 'opening' | 'closing' = 'closed') {
  return Object.fromEntries(readGateSensors(sensors, barrier).map((r) => [r.id, r]));
}

describe('readGateSensors', () => {
  it('пустая полоса: петля свободна, луч свободен, красный, связь есть', () => {
    const r = byId(IDLE);
    expect(r.loop).toMatchObject({ key: 'loop.free', tone: 'neutral' });
    expect(r.beam).toMatchObject({ key: 'beam.clear', tone: 'neutral' });
    expect(r.light).toMatchObject({ key: 'light.redIdle', tone: 'neutral' });
    expect(r.controller).toMatchObject({ key: 'controller.online', tone: 'success' });
  });

  it('машина на петле и под стрелой, зелёный — процесс и «можно ехать»', () => {
    const r = byId({ ...IDLE, loopOccupied: true, irBeamBlocked: true, trafficLight: 'green' }, 'open');
    expect(r.loop).toMatchObject({ key: 'loop.occupied', tone: 'info' });
    expect(r.beam).toMatchObject({ key: 'beam.blocked', tone: 'info' });
    expect(r.light).toMatchObject({ key: 'light.green', tone: 'success' });
  });

  it('красный при машине на петле — водитель ждёт решения; без машины — въезд закрыт', () => {
    expect(byId({ ...IDLE, loopOccupied: true }).light).toMatchObject({ key: 'light.red', tone: 'neutral' });
    expect(byId(IDLE).light).toMatchObject({ key: 'light.redIdle', tone: 'neutral' });
  });

  it('стрела опускается на перекрытый луч — внимание', () => {
    expect(byId({ ...IDLE, irBeamBlocked: true }, 'closing').beam).toMatchObject({ tone: 'warning' });
  });

  it('нет связи с контроллером — красный, светофор не горит — янтарный', () => {
    const r = byId({ ...IDLE, controllerOnline: false, trafficLight: 'off' });
    expect(r.controller).toMatchObject({ key: 'controller.offline', tone: 'danger' });
    expect(r.light).toMatchObject({ key: 'light.off', tone: 'warning' });
  });

  it('показаний нет — четыре датчика «нет данных» в порядке полосы', () => {
    const list = readGateSensors(null, 'closed');
    expect(list.map((r) => r.id)).toEqual(['loop', 'beam', 'light', 'controller']);
    expect(list.every((r) => r.key === null && r.tone === 'neutral')).toBe(true);
  });

  it('луч перекрыт без машины на петле — препятствие: красный, стрела не опустится', () => {
    const blocked = { ...IDLE, irBeamBlocked: true };
    expect(beamWithoutTruck(blocked)).toBe(true);
    const list = readGateSensors(blocked, 'open', true);
    expect(list.find((r) => r.id === 'beam')).toMatchObject({ key: 'beam.obstacle', tone: 'danger' });
  });
});

describe('препятствие и неисправность полосы', () => {
  it('машина под стрелой (петля занята) — не препятствие', () => {
    expect(beamWithoutTruck({ ...IDLE, irBeamBlocked: true, loopOccupied: true })).toBe(false);
    expect(beamWithoutTruck(IDLE)).toBe(false);
    expect(beamWithoutTruck(null)).toBe(false);
  });

  it('без связи с контроллером датчикам не верим — и это важнее препятствия', () => {
    const offline = { ...IDLE, irBeamBlocked: true, controllerOnline: false };
    expect(beamWithoutTruck(offline)).toBe(false);
    expect(laneFault(offline, true)).toBe('controllerOffline');
    expect(laneFault({ ...IDLE, irBeamBlocked: true }, true)).toBe('obstacle');
    expect(laneFault(IDLE, false)).toBeNull();
    expect(laneFault(null, true)).toBeNull();
  });
});

describe('laneClearOfTruck — машина уже проехала', () => {
  it('петля и луч свободны — машины в полосе нет', () => {
    expect(laneClearOfTruck(IDLE, false)).toBe(true);
  });

  it('луч перекрыт препятствием, петля свободна — машины в полосе нет', () => {
    expect(laneClearOfTruck({ ...IDLE, irBeamBlocked: true }, true)).toBe(true);
  });

  it('луч перекрыт, препятствие не подтверждено — это хвост прицепа, машина ещё проезжает', () => {
    expect(laneClearOfTruck({ ...IDLE, irBeamBlocked: true }, false)).toBe(false);
  });

  it('машина на петле, нет связи или нет данных — считаем, что машина в полосе', () => {
    expect(laneClearOfTruck({ ...IDLE, loopOccupied: true }, false)).toBe(false);
    expect(laneClearOfTruck({ ...IDLE, controllerOnline: false }, false)).toBe(false);
    expect(laneClearOfTruck(null, false)).toBe(false);
  });
});
