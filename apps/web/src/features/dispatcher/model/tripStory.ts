/**
 * Рейс простыми словами для карточки машины: где она сейчас и что будет дальше.
 * Чистая функция: место (station) берём с карты, если машина там есть, иначе — по статусу.
 */
import type { Direction, ScaleStateDTO, VisitDTO } from '@tz/shared';
import type { Station } from '@/features/map/site/stations';

const ON_PLATFORM_KG = 500;

export type Whereabouts =
  | { readonly kind: 'not_departed' }
  | { readonly kind: 'on_road'; readonly km: number | null; readonly gps: boolean; readonly stopped: boolean; readonly breakdown: boolean }
  | { readonly kind: 'parking'; readonly stall: number | null }
  | { readonly kind: 'to_gate'; readonly lane: 'booked' | 'walk_in' }
  | { readonly kind: 'at_barrier'; readonly lane: 'booked' | 'walk_in' }
  | { readonly kind: 'to_scale'; readonly scaleId: string | null }
  | { readonly kind: 'on_scale'; readonly scaleId: string; readonly second: boolean }
  | { readonly kind: 'to_point'; readonly pointId: string | null }
  | { readonly kind: 'at_point'; readonly pointId: string | null; readonly queued: boolean }
  | { readonly kind: 'leaving' }
  | { readonly kind: 'hold'; readonly reason: string | null }
  | { readonly kind: 'closed'; readonly status: 'completed' | 'cancelled' | 'no_show' };

export type NextStep =
  | { readonly kind: 'arrive' }
  | { readonly kind: 'wait_call'; readonly position: number | null }
  | { readonly kind: 'camera' }
  | { readonly kind: 'weigh'; readonly scaleId: string | null; readonly second: boolean }
  | { readonly kind: 'process'; readonly direction: Direction; readonly pointId: string | null }
  | { readonly kind: 'exit' }
  | { readonly kind: 'decide' }
  | { readonly kind: 'none' };

export interface TripStory {
  readonly where: Whereabouts;
  readonly next: NextStep;
}

function platformOf(visit: VisitDTO, scales: Readonly<Record<string, ScaleStateDTO | undefined>>): string | null {
  for (const [id, scale] of Object.entries(scales)) if (scale?.visitId === visit.id && scale.kg >= ON_PLATFORM_KG) return id;
  return null;
}

export function tripStory(
  visit: VisitDTO,
  station: Station | null,
  scales: Readonly<Record<string, ScaleStateDTO | undefined>>,
  pointOfMaterial: string | null,
): TripStory {
  const lane = visit.channel === 'walk_in' ? 'walk_in' : 'booked';
  // Место разгрузки/погрузки: pointId рейса, если это не КПП, стоянка или весы (сервер пишет туда и текущие весы).
  const service = visit.pointId !== null && visit.pointId !== 'gate1' && visit.pointId !== 'parking' && visit.pointId !== 'exit1' && !(visit.pointId in scales);
  const point = service ? visit.pointId : pointOfMaterial;
  const platform = platformOf(visit, scales);
  switch (visit.status) {
    case 'booked':
      return { where: { kind: 'not_departed' }, next: { kind: 'arrive' } };
    case 'en_route':
      return {
        where: { kind: 'on_road', km: visit.eta.distanceKm, gps: visit.eta.source === 'gps', stopped: visit.eta.stopped, breakdown: visit.breakdownAt !== null },
        next: { kind: 'arrive' },
      };
    case 'arrived':
      return { where: { kind: 'parking', stall: station?.stall ?? null }, next: { kind: 'wait_call', position: visit.queuePosition } };
    case 'called':
      return {
        where: station?.kind === 'parking' ? { kind: 'parking', stall: station.stall ?? null } : { kind: 'to_gate', lane },
        next: { kind: 'camera' },
      };
    case 'at_gate':
      if (platform) return { where: { kind: 'on_scale', scaleId: platform, second: false }, next: { kind: 'process', direction: visit.direction, pointId: point } };
      if (station?.kind === 'scale_queue') return { where: { kind: 'to_scale', scaleId: station.scaleId ?? visit.weighbridgeId }, next: { kind: 'weigh', scaleId: station.scaleId ?? visit.weighbridgeId, second: false } };
      return { where: { kind: 'at_barrier', lane }, next: { kind: 'weigh', scaleId: visit.weighbridgeId, second: false } };
    case 'weigh_in':
      if (platform) return { where: { kind: 'on_scale', scaleId: platform, second: false }, next: { kind: 'process', direction: visit.direction, pointId: point } };
      return { where: { kind: 'to_point', pointId: point }, next: { kind: 'process', direction: visit.direction, pointId: point } };
    case 'processing':
      if (platform) return { where: { kind: 'on_scale', scaleId: platform, second: true }, next: { kind: 'exit' } };
      return {
        where: { kind: 'at_point', pointId: point, queued: station?.kind === 'bay_queue' },
        next: { kind: 'weigh', scaleId: visit.weighbridgeId, second: true },
      };
    case 'weigh_out':
      if (platform) return { where: { kind: 'on_scale', scaleId: platform, second: true }, next: { kind: 'exit' } };
      // «Выезжает» уже говорит, что дальше: повторять «Выезд» в следующей строке не нужно.
      return { where: { kind: 'leaving' }, next: { kind: 'none' } };
    case 'hold':
      return { where: { kind: 'hold', reason: visit.holdReason }, next: { kind: 'decide' } };
    case 'completed':
    case 'cancelled':
    case 'no_show':
      return { where: { kind: 'closed', status: visit.status }, next: { kind: 'none' } };
  }
}
