/**
 * Показания полосы КПП, выведенные из положения стрелы, — когда петли и ИК-луча нет
 * (простое реле, мгновенный шлагбаум прогрева): петля и луч считаются свободными,
 * светофор зелёный только при полностью открытой стреле, без связи с контроллером — выключен.
 */
import type { BarrierState } from '@tz/shared';
import type { LaneSensors } from '../types';

/**
 * Светофор полосы. Зелёный — «водителю можно проезжать»: стрела поднята до конца и пропущенная
 * машина ещё не уехала (vehicleMayGo). Стрела поднята, но ждёт, чтобы опуститься (машина уехала,
 * под стрелой препятствие), — красный: следующему водителю ехать нельзя.
 */
export function trafficLightFor(state: BarrierState, online: boolean, vehicleMayGo = true): LaneSensors['trafficLight'] {
  if (!online) return 'off';
  return state === 'open' && vehicleMayGo ? 'green' : 'red';
}

export function boomDerivedSensors(state: BarrierState, online: boolean, vehicleMayGo = true): LaneSensors {
  return {
    loopOccupied: false,
    irBeamBlocked: false,
    trafficLight: trafficLightFor(state, online, vehicleMayGo),
    controllerOnline: online,
  };
}

export function sameLaneSensors(a: LaneSensors, b: LaneSensors): boolean {
  return (
    a.loopOccupied === b.loopOccupied &&
    a.irBeamBlocked === b.irBeamBlocked &&
    a.trafficLight === b.trafficLight &&
    a.controllerOnline === b.controllerOnline
  );
}
