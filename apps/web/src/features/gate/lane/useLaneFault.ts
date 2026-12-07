/**
 * Неисправность полосы КПП для экрана: препятствие под стрелой или нет связи с контроллером шлагбаума.
 *
 * Препятствие — луч перекрыт без машины на петле дольше OBSTACLE_GRACE_MS (хвост прицепа освобождает
 * петлю на секунду раньше луча). Раз замеченное, оно держится, пока луч не освободится: следующая
 * машина, вставшая на петлю, не объясняет луч, перекрытый ещё до неё.
 */
import type { GateSensorsDTO } from '@tz/shared';
import { useState } from 'react';
import { useDelayedFlag } from '@/ui';
import { beamWithoutTruck, laneFault, OBSTACLE_GRACE_MS, type LaneFault } from './gateSensors';

export interface LaneFaultState {
  fault: LaneFault | null;
  /** Под стрелой препятствие — стрела не опустится. */
  obstacle: boolean;
}

export function useLaneFault(sensors: GateSensorsDTO | null | undefined): LaneFaultState {
  const confirmed = useDelayedFlag(beamWithoutTruck(sensors), OBSTACLE_GRACE_MS);
  const beamBlocked = sensors != null && sensors.controllerOnline && sensors.irBeamBlocked;
  const [latched, setLatched] = useState(false);
  // Защёлка: ставим, когда препятствие подтвердилось, снимаем, когда луч свободен (setState при рендере).
  if (confirmed && !latched) setLatched(true);
  if (!beamBlocked && latched) setLatched(false);
  const obstacle = beamBlocked && (confirmed || latched);
  return { fault: laneFault(sensors, obstacle), obstacle };
}
