import type { BarrierState, GateSensorsDTO } from '@tz/shared';
import { describe, expect, it } from 'vitest';
import { NO_PASS, trackPass, type PassState } from './passTracking';

const EMPTY: GateSensorsDTO = { loopOccupied: false, irBeamBlocked: false, trafficLight: 'red', controllerOnline: true };
const ON_LOOP: GateSensorsDTO = { ...EMPTY, loopOccupied: true };
const UNDER_BOOM: GateSensorsDTO = { ...EMPTY, irBeamBlocked: true };

/** Прогоняет показания по очереди: [датчики, подтверждённое препятствие, стрела (по умолчанию поднята)]. */
function run(
  readId: string | null,
  steps: readonly (readonly [GateSensorsDTO | null, boolean, BarrierState?])[],
  from: PassState = NO_PASS,
): PassState {
  return steps.reduce((state, [sensors, obstacle, barrier = 'open']) => trackPass(state, readId, sensors, barrier, obstacle), from);
}

describe('trackPass — проехала ли машина последнего чтения', () => {
  it('обычный проезд: петля → под стрелой → пусто', () => {
    const state = run('r1', [[ON_LOOP, false], [UNDER_BOOM, false], [EMPTY, false]]);
    expect(state.passed).toBe(true);
  });

  it('машина проехала, стрелу держит препятствие — проехала, хотя стрела поднята', () => {
    const state = run('r1', [[ON_LOOP, false], [UNDER_BOOM, false], [UNDER_BOOM, true]]);
    expect(state.passed).toBe(true);
  });

  it('луч перекрыт, препятствие ещё не подтверждено — машина ещё под стрелой', () => {
    expect(run('r1', [[ON_LOOP, false], [UNDER_BOOM, false]]).passed).toBe(false);
  });

  it('стрела опущена: петля освободилась без проезда (машина ждёт охрану) — не проехала', () => {
    const waiting = run('r1', [[ON_LOOP, false, 'closed'], [EMPTY, false, 'closed']]);
    expect(waiting.passed).toBe(false);
    // Охрана пропустила: стрела поднялась, машина на петле, потом полоса пуста — проехала.
    expect(run('r1', [[ON_LOOP, false, 'opening'], [UNDER_BOOM, false], [EMPTY, false, 'closing']], waiting).passed).toBe(true);
  });

  it('стрела ещё опускается после прошлой машины, а новая уже на петле — новая не проехала', () => {
    expect(run('r2', [[ON_LOOP, false, 'closing'], [EMPTY, false, 'closing'], [EMPTY, false, 'closed']]).passed).toBe(false);
  });

  it('машину в полосе не видели (вручную, веб-камера) — не решаем, пусто или нет', () => {
    expect(run('r1', [[EMPTY, false], [EMPTY, false]]).passed).toBe(false);
  });

  it('новое чтение начинает заново; следующая машина на петле не «воскрешает» проехавшую', () => {
    const passed = run('r1', [[ON_LOOP, false], [EMPTY, false]]);
    expect(trackPass(passed, 'r1', ON_LOOP, 'open', false).passed).toBe(true);
    const next = trackPass(passed, 'r2', ON_LOOP, 'opening', false);
    expect(next).toMatchObject({ readId: 'r2', sawTruck: true, passed: false });
  });

  it('без связи с контроллером и без данных датчикам не верим', () => {
    expect(run('r1', [[ON_LOOP, false], [{ ...EMPTY, controllerOnline: false }, false]]).passed).toBe(false);
    expect(run('r1', [[ON_LOOP, false], [null, false]]).passed).toBe(false);
  });

  it('экран открыли сразу после проезда: полоса пуста — стоп-кадр, а не живой кадр', () => {
    // Стрела ещё опускается за проехавшей машиной, которую мы не видели.
    expect(trackPass(NO_PASS, 'r1', EMPTY, 'closing', false, true).passed).toBe(true);
    expect(trackPass(NO_PASS, 'r1', EMPTY, 'closed', false, true).passed).toBe(true);
    // Машина ещё в полосе — решаем по датчикам, как обычно.
    const onLoop = trackPass(NO_PASS, 'r1', ON_LOOP, 'opening', false, true);
    expect(onLoop).toMatchObject({ sawTruck: true, passed: false });
    expect(trackPass(onLoop, 'r1', EMPTY, 'closing', false, true).passed).toBe(true);
  });

  it('восстановленное чтение: «пусто» считается только при первом взгляде и при живых датчиках', () => {
    // Стояла на петле перед опущенной стрелой и отъехала без проезда — не проехала.
    const waiting = trackPass(NO_PASS, 'r1', ON_LOOP, 'closed', false, true);
    expect(trackPass(waiting, 'r1', EMPTY, 'closed', false, true).passed).toBe(false);
    // Без связи с контроллером или без датчиков — не знаем.
    expect(trackPass(NO_PASS, 'r1', { ...EMPTY, controllerOnline: false }, 'closed', false, true).passed).toBe(false);
    expect(trackPass(NO_PASS, 'r1', null, 'closed', false, true).passed).toBe(false);
    // Новое чтение, пришедшее при открытом экране, — по-старому: машину не видели — не решаем.
    expect(trackPass(NO_PASS, 'r2', EMPTY, 'closed', false).passed).toBe(false);
  });

  it('ничего не изменилось — тот же объект (можно звать при рендере)', () => {
    const state = run('r1', [[ON_LOOP, false]]);
    expect(trackPass(state, 'r1', ON_LOOP, 'open', false)).toBe(state);
    expect(trackPass(NO_PASS, null, ON_LOOP, 'open', false)).toBe(NO_PASS);
  });
});
