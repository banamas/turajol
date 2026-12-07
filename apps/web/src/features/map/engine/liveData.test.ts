import type { GateSensorsDTO, GateStateDTO } from '@tz/shared';
import { describe, expect, it } from 'vitest';
import { ll } from '../testing/fixtureSite';
import { gateLook, liveFeatureStates, liveLabels, type LiveTexts, type SiteIndex } from './liveData';
import { sitePalette, STATE_COLORS } from './palette';

const SENSORS_OK: GateSensorsDTO = { loopOccupied: false, irBeamBlocked: false, trafficLight: 'red', controllerOnline: true };

const gate = (barrier: GateStateDTO['barrier'], sensors: Partial<GateSensorsDTO> = {}): GateStateDTO => ({
  gateId: 'gate1',
  name: { ru: 'КПП', kk: 'КПП', en: 'Gate' },
  barrier,
  lastRead: null,
  currentVisitId: null,
  sensors: { ...SENSORS_OK, ...sensors },
});

const INDEX: SiteIndex = {
  weighbridges: new Map(),
  bays: new Map(),
  parking: null,
  gatehouse: { fid: 'gatehouse', center: ll(260, 10) },
  hold: null,
  barriers: new Map([
    ['booked', 'barrier_booked'],
    ['walk_in', 'barrier_walk_in'],
    ['exit', 'barrier_exit'],
  ]),
  stallCount: 0,
};

const TEXTS: LiveTexts = {
  siteName: 'Завод',
  weighbridge: (name) => name,
  parking: (occupied, total) => `${occupied}/${total}`,
  gate: (look) => `gate:${look ?? 'unknown'}`,
  hold: (count) => String(count),
};

function barrierStates(state: GateStateDTO | undefined): Record<string, unknown> {
  const states = liveFeatureStates({ index: INDEX, stations: new Map(), scales: {}, gate: state, visitById: () => undefined }, () => null);
  return Object.fromEntries([...INDEX.barriers.values()].map((fid) => [fid, states.get(fid)?.barrier]));
}

function gateLabel(state: GateStateDTO | undefined) {
  const palette = sitePalette('light', 'satellite');
  const labels = liveLabels({
    index: INDEX,
    stations: new Map(),
    scales: {},
    gate: state,
    visitById: () => undefined,
    siteCenter: ll(250, 0),
    texts: TEXTS,
    palette,
  });
  const label = labels.features.find((f) => f.properties.role === 'gate')!.properties;
  return { text: label.text, color: label.color, muted: palette.textMuted };
}

describe('шлагбаум КПП на карте', () => {
  it('закрытый шлагбаум — обычное состояние, не красный', () => {
    const label = gateLabel(gate('closed'));
    expect(label.text).toBe('gate:closed');
    expect(label.color).toBe(label.muted);
    expect(label.color).not.toBe(STATE_COLORS.action);
    expect(barrierStates(gate('closed'))).toEqual({ barrier_booked: 'closed', barrier_walk_in: 'closed', barrier_exit: 'none' });
  });

  it('стрела движется — процесс, открыт — зелёный', () => {
    expect(gateLabel(gate('opening')).color).toBe(STATE_COLORS.process);
    expect(gateLabel(gate('closing')).color).toBe(STATE_COLORS.process);
    expect(gateLabel(gate('open')).color).toBe(STATE_COLORS.ok);
  });

  it('красный — только неисправность: нет связи с контроллером', () => {
    const state = gate('closed', { controllerOnline: false });
    expect(gateLook(state)).toBe('offline');
    expect(gateLabel(state)).toMatchObject({ text: 'gate:offline', color: STATE_COLORS.action });
    expect(barrierStates(state)).toEqual({ barrier_booked: 'fault', barrier_walk_in: 'fault', barrier_exit: 'none' });
  });

  it('помеха под опущенной стрелой без машины на петле — неисправность', () => {
    expect(gateLook(gate('closed', { irBeamBlocked: true }))).toBe('obstacle');
    expect(gateLabel(gate('closed', { irBeamBlocked: true })).color).toBe(STATE_COLORS.action);
  });

  it('луч перекрыт при проезде машины — норма', () => {
    // Машина на петле или стрела поднята (хвост ещё в луче, с петли уже съехала).
    expect(gateLook(gate('closed', { irBeamBlocked: true, loopOccupied: true }))).toBe('closed');
    expect(gateLook(gate('open', { irBeamBlocked: true }))).toBe('open');
    expect(gateLook(gate('closing', { irBeamBlocked: true }))).toBe('closing');
  });

  it('нет данных о КПП — подпись без состояния, шлагбаумы нейтральные', () => {
    expect(gateLook(undefined)).toBeNull();
    expect(gateLabel(undefined).text).toBe('gate:unknown');
    expect(barrierStates(undefined)).toEqual({ barrier_booked: 'none', barrier_walk_in: 'none', barrier_exit: 'none' });
  });
});
