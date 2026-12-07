/**
 * Демо-неисправности оборудования: длятся заданное РЕАЛЬНОЕ время при любой скорости демо
 * (на ×60 сорок пять секунд — это 45 минут модели), на паузе стоят, проходят сами.
 */
import { describe, expect, it } from 'vitest';
import type { BarrierState, PlatformBeam } from '@tz/shared';
import { MINUTE } from '@tz/shared';
import type { SimContext } from '../../src/sim/context';
import { AXLE_WAIT_REAL_MS, DemoFaults, FAULT_REAL_MS, OBSTACLE_WAIT_REAL_MS } from '../../src/sim/faults';
import type { PlatformScale, SimHardware } from '../../src/sim/hardware';

interface FakePlatform extends PlatformScale {
  axleOff: PlatformBeam | null;
  linkLost: boolean;
}

function fakePlatform(): FakePlatform {
  const p: FakePlatform = {
    axleOff: null,
    linkLost: false,
    placeLoad: () => undefined,
    removeLoad: () => undefined,
    setAxleOff: (beam) => void (p.axleOff = beam),
    setLinkLost: (lost) => void (p.linkLost = lost),
  };
  return p;
}

function stand(speed = 1) {
  const platforms = { wb1: fakePlatform(), wb2: fakePlatform() };
  /** passing — визит, для которого поднята стрела; 'live…' — машина жюри (не симулятор). */
  const lane = { boom: 'closed' as BarrierState, obstacle: false, passing: null as string | null };
  const hardware = {
    platform: (id: string) => platforms[id as keyof typeof platforms] ?? null,
    barrierState: () => lane.boom,
    setGateObstacle: (blocked: boolean) => void (lane.obstacle = blocked),
  } as unknown as SimHardware;
  const clock = { speed, now: 0 };
  /** Сообщения журнала (info/warn/error) — чтобы проверить, что снятый сценарий записан. */
  const logged: string[] = [];
  const record = (_obj: unknown, msg?: string) => void logged.push(msg ?? '');
  const ctx = {
    hardware,
    log: { debug: record, info: record, warn: record, error: record },
    services: {
      ctx: { timeScale: () => clock.speed },
      visits: { find: (id: string) => ({ status: 'at_gate', simulated: !id.startsWith('live') }) },
      gate: { state: () => ({ currentVisitId: lane.passing }) },
    },
  } as unknown as SimContext;
  const faults = new DemoFaults();
  faults.step(clock.now, ctx);
  /** Прошло realMs реального времени при текущей скорости часов. */
  const advanceReal = (realMs: number) => {
    clock.now += realMs * clock.speed;
    faults.step(clock.now, ctx);
  };
  return { faults, hardware, platforms, lane, clock, ctx, logged, advanceReal };
}

describe('демо-неисправности', () => {
  it('обрыв связи держится 45 с реального времени и на ×60 (45 минут модели), потом связь возвращается', () => {
    const s = stand(60);
    expect(s.faults.loseLink('wb1', s.hardware)).toBe(true);
    expect(s.platforms.wb1.linkLost).toBe(true);
    s.advanceReal(44_000);
    expect(s.clock.now).toBe(44 * MINUTE);
    expect(s.platforms.wb1.linkLost).toBe(true);
    s.advanceReal(1_000);
    expect(s.platforms.wb1.linkLost).toBe(false);
    expect(s.faults.loseLink('wb9', s.hardware)).toBe(false); // таких весов в симуляторе нет
  });

  it('на паузе неисправность стоит; смена скорости не сокращает реальную длительность', () => {
    const s = stand(10);
    s.faults.loseLink('wb2', s.hardware);
    s.advanceReal(20_000);
    s.faults.step(s.clock.now, s.ctx); // пауза: модельное время не идёт
    s.clock.speed = 120;
    s.advanceReal(24_000);
    expect(s.platforms.wb2.linkLost).toBe(true);
    s.advanceReal(1_500);
    expect(s.platforms.wb2.linkLost).toBe(false);
  });

  it('колесо на краю: ждёт свою машину, у неё — с момента заезда 45 с, потом машина встаёт целиком', () => {
    const s = stand();
    s.faults.armAxleOff({ visitId: 'v2', scaleId: null }, s.hardware);
    s.faults.beforeMount('wb1', 'v1', s.hardware); // другая машина — не она
    expect(s.platforms.wb1.axleOff).toBeNull();
    s.advanceReal(60_000); // пока не заехала, отсчёта нет
    s.faults.beforeMount('wb2', 'v2', s.hardware);
    expect(s.platforms.wb2.axleOff).toBe('entry');
    s.advanceReal(FAULT_REAL_MS.axleOff - 1_000);
    expect(s.platforms.wb2.axleOff).toBe('entry');
    s.advanceReal(1_000);
    expect(s.platforms.wb2.axleOff).toBeNull();
  });

  it('машина уже стоит на весах — колесо на краю у неё сразу; повторный запуск заканчивает прежний случай', () => {
    const s = stand();
    s.faults.armAxleOff({ visitId: 'v1', scaleId: 'wb1' }, s.hardware);
    expect(s.platforms.wb1.axleOff).toBe('entry');
    s.faults.armAxleOff({ visitId: null, scaleId: null }, s.hardware);
    expect(s.platforms.wb1.axleOff).toBeNull();
    s.faults.beforeMount('wb2', 'v7', s.hardware); // «первая, что заедет»
    expect(s.platforms.wb2.axleOff).toBe('entry');
  });

  it('препятствие под стрелой: ждёт, пока стрела пойдёт вверх, держится 30 с', () => {
    const s = stand();
    s.faults.armObstacle();
    expect(s.lane.obstacle).toBe(false);
    s.advanceReal(5_000);
    s.lane.boom = 'opening';
    s.advanceReal(250);
    expect(s.lane.obstacle).toBe(true);
    s.advanceReal(FAULT_REAL_MS.gateObstacle - 500);
    expect(s.lane.obstacle).toBe(true);
    s.advanceReal(500);
    expect(s.lane.obstacle).toBe(false);
  });

  it('препятствие под закрытой стрелой не появляется: ждёт следующего подъёма, держится 30 с с появления', () => {
    const s = stand(10);
    s.faults.armObstacle();
    // Прежние 20 с ожидания прошли, а стрела закрыта — препятствия нет (на экране было бы «закрыт» + «не опустится»).
    s.advanceReal(20_000);
    expect(s.lane.obstacle).toBe(false);
    s.advanceReal(60_000);
    s.faults.step(s.clock.now, s.ctx); // пауза: ожидание не тратится
    expect(s.lane.obstacle).toBe(false);
    // Стрела опускается за проехавшей машиной — тоже не то: ждём подъёма для следующей.
    s.lane.boom = 'closing';
    s.advanceReal(1_000);
    expect(s.lane.obstacle).toBe(false);
    s.lane.boom = 'open';
    s.advanceReal(250);
    expect(s.lane.obstacle).toBe(true);
    // 30 с реального времени — с момента появления, а не с запуска сценария.
    s.advanceReal(FAULT_REAL_MS.gateObstacle - 500);
    expect(s.lane.obstacle).toBe(true);
    s.advanceReal(500);
    expect(s.lane.obstacle).toBe(false);
    expect(s.logged).toEqual([]);
  });

  it('стрелу так и не подняли за 3 мин — сценарий снимается сам и пишет в журнал', () => {
    const s = stand(60);
    s.faults.armObstacle();
    s.advanceReal(OBSTACLE_WAIT_REAL_MS - 250);
    expect(s.logged).toEqual([]);
    s.advanceReal(250);
    expect(s.lane.obstacle).toBe(false);
    expect(s.logged).toHaveLength(1);
    expect(s.logged[0]).toMatch(/gate obstacle cancelled/);
    // Снятый сценарий больше не срабатывает на следующей машине.
    s.lane.boom = 'opening';
    s.advanceReal(250);
    expect(s.lane.obstacle).toBe(false);
  });

  it('колесо на краю «на первую машину» не достаётся машине жюри — только машине симулятора', () => {
    const s = stand();
    s.faults.armAxleOff({ visitId: null, scaleId: null }, s.hardware);
    s.faults.beforeMount('wb1', 'live1', s.hardware, false);
    expect(s.platforms.wb1.axleOff).toBeNull();
    s.faults.beforeMount('wb2', 'v3', s.hardware, true);
    expect(s.platforms.wb2.axleOff).toBe('entry');
  });

  it('колесо на краю без машины ждёт 3 мин, потом снимается само и пишет в журнал', () => {
    const s = stand(10);
    s.faults.armAxleOff({ visitId: null, scaleId: null }, s.hardware);
    s.advanceReal(AXLE_WAIT_REAL_MS - 250);
    expect(s.logged).toEqual([]);
    s.advanceReal(250);
    expect(s.logged).toHaveLength(1);
    expect(s.logged[0]).toMatch(/axle-off cancelled/);
    // Снятый сценарий больше не срабатывает на следующей машине.
    s.faults.beforeMount('wb1', 'v4', s.hardware, true);
    expect(s.platforms.wb1.axleOff).toBeNull();
  });

  it('препятствие не появляется, когда стрелу подняли для машины жюри, — ждёт машину симулятора', () => {
    const s = stand();
    s.faults.armObstacle();
    s.lane.boom = 'open';
    s.lane.passing = 'live1';
    s.advanceReal(1_000);
    expect(s.lane.obstacle).toBe(false);
    s.lane.boom = 'closed';
    s.lane.passing = null;
    s.advanceReal(5_000);
    s.lane.boom = 'opening';
    s.lane.passing = 'v9';
    s.advanceReal(250);
    expect(s.lane.obstacle).toBe(true);
  });

  it('clear() снимает всё сразу (новый демо-день)', () => {
    const s = stand();
    s.faults.loseLink('wb1', s.hardware);
    s.faults.armAxleOff({ visitId: 'v1', scaleId: 'wb2' }, s.hardware);
    s.lane.boom = 'open';
    s.faults.armObstacle();
    s.faults.clear(s.hardware);
    expect([s.platforms.wb1.linkLost, s.platforms.wb2.axleOff, s.lane.obstacle]).toEqual([false, null, false]);
  });
});
