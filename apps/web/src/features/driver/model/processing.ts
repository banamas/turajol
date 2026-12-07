/**
 * Разгрузка (погрузка) — самый долгий тихий этап рейса: 10–20 минут водитель стоит у склада, и экран
 * без движения выглядит зависшим. Поэтому показываем, сколько этап уже идёт — от съезда с весов
 * (times.processingAt) до сейчас. Срок окончания не обещаем: он зависит от склада, а не от системы.
 */
import type { VisitDTO } from '@tz/shared';

/** Сколько идёт разгрузка/погрузка, мс; null — визит не на этом этапе или время начала неизвестно. */
export function processingElapsedMs(visit: Pick<VisitDTO, 'status' | 'times'>, now: number): number | null {
  if (visit.status !== 'processing' || visit.times.processingAt === null) return null;
  return Math.max(0, now - visit.times.processingAt);
}
