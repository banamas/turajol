/**
 * Датчики полосы КПП простыми словами (docs/DATA_PRINCIPLES.md §3–4): у каждого — состояние словом,
 * тон (цвет + иконка рядом) и что это значит для охранника. Сырые флаги контроллера сюда не доходят.
 *
 * Препятствие под стрелой: ИК-луч перекрыт, а на петле перед шлагбаумом машины нет — это не проезд,
 * а человек, упавший груз, конус. Пока оно там, автоматика стрелу не опустит.
 */
import type { BarrierState, GateSensorsDTO } from '@tz/shared';
import type { Tone } from '@/ui';

export type SensorId = 'loop' | 'beam' | 'light' | 'controller';

/** Ключ состояния в словаре gate.sensors.* (у каждого есть пара «…Hint» — что это значит). */
export type SensorKey =
  | 'loop.occupied'
  | 'loop.free'
  | 'beam.blocked'
  | 'beam.obstacle'
  | 'beam.clear'
  | 'light.green'
  | 'light.red'
  | 'light.redIdle'
  | 'light.off'
  | 'controller.online'
  | 'controller.offline';

export interface SensorReading {
  id: SensorId;
  /** null — контроллер не прислал показания. */
  key: SensorKey | null;
  tone: Tone;
}

const SENSOR_ORDER: readonly SensorId[] = ['loop', 'beam', 'light', 'controller'];

/** Неисправность полосы, о которой охраннику нужно сказать крупно, над ответом поста. */
export type LaneFault = 'obstacle' | 'controllerOffline';

/**
 * Луч перекрыт без машины на петле. Длинный полуприцеп освобождает петлю на секунду раньше луча,
 * поэтому экран называет это препятствием, только если так держится дольше OBSTACLE_GRACE_MS (useLaneFault).
 */
export function beamWithoutTruck(sensors: GateSensorsDTO | null | undefined): boolean {
  return sensors != null && sensors.controllerOnline && sensors.irBeamBlocked && !sensors.loopOccupied;
}

/** Сколько реального времени луч может быть перекрыт без машины на петле, пока хвост прицепа проезжает. */
export const OBSTACLE_GRACE_MS = 2_000;

/**
 * Машины в полосе уже нет: петля свободна, а луч под стрелой свободен или перекрыт препятствием, а не
 * машиной (obstacle — подтверждённое, useLaneFault). Так видно, что машина проехала, даже когда стрела
 * поднята: её держит препятствие. Без связи с контроллером датчикам не верим — false.
 */
export function laneClearOfTruck(sensors: GateSensorsDTO | null | undefined, obstacle: boolean): boolean {
  if (!sensors || !sensors.controllerOnline || sensors.loopOccupied) return false;
  return !sensors.irBeamBlocked || obstacle;
}

/** Главная неисправность полосы: нет связи со шлагбаумом важнее препятствия (тогда команды не доходят вовсе). */
export function laneFault(sensors: GateSensorsDTO | null | undefined, obstacle: boolean): LaneFault | null {
  if (!sensors) return null;
  if (!sensors.controllerOnline) return 'controllerOffline';
  return obstacle ? 'obstacle' : null;
}

function reading(
  id: SensorId,
  sensors: GateSensorsDTO,
  barrier: BarrierState,
  obstacle: boolean,
): SensorReading {
  switch (id) {
    case 'loop':
      // Машина на петле — идёт процесс (синий); пустая петля — обычное ожидание (серый).
      return sensors.loopOccupied
        ? { id, key: 'loop.occupied', tone: 'info' }
        : { id, key: 'loop.free', tone: 'neutral' };
    case 'beam':
      if (!sensors.irBeamBlocked) return { id, key: 'beam.clear', tone: 'neutral' };
      // Препятствие — нужно действие охранника (красный); машина под стрелой — процесс (синий).
      if (obstacle) return { id, key: 'beam.obstacle', tone: 'danger' };
      // Стрела пошла вниз, а под ней машина: контроллер её остановит, но охраннику — внимание.
      return { id, key: 'beam.blocked', tone: barrier === 'closing' ? 'warning' : 'info' };
    case 'light':
      if (sensors.trafficLight === 'green') return { id, key: 'light.green', tone: 'success' };
      // Красный при машине на петле — водитель ждёт решения; без машины — въезд просто закрыт.
      if (sensors.trafficLight === 'red') {
        return { id, key: sensors.loopOccupied ? 'light.red' : 'light.redIdle', tone: 'neutral' };
      }
      return { id, key: 'light.off', tone: 'warning' };
    case 'controller':
      return sensors.controllerOnline
        ? { id, key: 'controller.online', tone: 'success' }
        : { id, key: 'controller.offline', tone: 'danger' };
  }
}

/**
 * Показания датчиков по порядку полосы: петля → луч → светофор → связь с контроллером.
 * obstacle — луч перекрыт без машины достаточно долго (useLaneFault), а не мгновенный флаг.
 */
export function readGateSensors(
  sensors: GateSensorsDTO | null | undefined,
  barrier: BarrierState,
  obstacle = false,
): SensorReading[] {
  return SENSOR_ORDER.map((id) =>
    sensors ? reading(id, sensors, barrier, obstacle) : { id, key: null, tone: 'neutral' },
  );
}
