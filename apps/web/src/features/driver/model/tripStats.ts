/**
 * Итог рейса для «сильного финала» (правило «пика и конца»): сколько времени заняла машина на заводе
 * и как это соотносится с ожиданием у ворот «до внедрения» из аудита завода.
 */
import { MINUTE, type VisitDTO } from '@tz/shared';

/**
 * Время на заводе — от въезда через КПП до выезда, мс (как в уведомлении сервера «На заводе N мин»);
 * null — рейс не завершён.
 */
export function timeAtPlantMs(visit: Pick<VisitDTO, 'times'>): number | null {
  const { gateInAt, gateOutAt } = visit.times;
  if (gateInAt === null || gateOutAt === null || gateOutAt < gateInAt) return null;
  return gateOutAt - gateInAt;
}

/**
 * Насколько быстрее базовой линии (мс, > 0) — или null, если не быстрее.
 * Сравниваем честно: со всем временем на заводе, а база — только ожидание у ворот.
 */
export function fasterThanBaselineMs(atPlantMs: number, baselineWaitMin: number): number | null {
  const gain = baselineWaitMin * MINUTE - atPlantMs;
  return gain >= MINUTE ? gain : null;
}
