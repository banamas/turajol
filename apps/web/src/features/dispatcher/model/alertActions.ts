/**
 * Что сделать по тревоге — кнопка рядом с текстом (docs/DATA_PRINCIPLES.md §5):
 * задержать / выпустить, перенести окно, позвонить водителю, открыть КПП, весовую, отчёт, склад.
 */
import { canTransition, type AlertDTO, type AlertType, type VisitDTO, type VisitStatus } from '@tz/shared';

export type AlertAction = 'hold' | 'release' | 'move' | 'callDriver' | 'gate' | 'scale' | 'report' | 'stock';

/** Тревоги про вес: «закрыть» = пропустить машину с этим весом. */
const WEIGHT_TYPES: readonly AlertType[] = [
  'weight_discrepancy',
  'overload',
  'tare_anomaly',
  'manual_weight',
  'reweigh_request',
];
const MOVABLE: readonly VisitStatus[] = ['booked', 'en_route', 'arrived'];

export function isWeightAlert(alert: Pick<AlertDTO, 'type'>): boolean {
  return WEIGHT_TYPES.includes(alert.type);
}

export function alertAction(alert: Pick<AlertDTO, 'type'>, visit: VisitDTO | undefined): AlertAction | null {
  switch (alert.type) {
    case 'weight_discrepancy':
    case 'overload':
    case 'tare_anomaly':
    case 'manual_weight':
    case 'reweigh_request':
      if (!visit) return null;
      if (visit.status === 'hold') return 'release';
      return canTransition(visit.status, 'hold') ? 'hold' : null;
    case 'late_risk':
      if (!visit) return null;
      return MOVABLE.includes(visit.status) ? 'move' : 'callDriver';
    case 'breakdown':
    case 'stopped_vehicle':
    case 'no_show':
    case 'call_expired':
    case 'overstay':
      return visit ? 'callDriver' : null;
    // Колесо на краю: водителю уже ушла подсказка — не помогло, звоним ему; машины не знаем — к весовщику.
    case 'platform_beam':
      return visit ? 'callDriver' : 'scale';
    // Весы без связи: на экране весовой видно, что с машиной на платформе и куда ушла очередь.
    case 'scale_offline':
      return 'scale';
    case 'unknown_plate':
    case 'low_confidence_read':
      return 'gate';
    case 'stock_low':
    case 'silo_full':
      return 'stock';
    case 'supplier_bias':
      return 'report';
  }
}

/** Весы, о которых тревога (params.scaleId), — для ссылки «Весовая»; null — тревога не про весы. */
export function alertScaleId(alert: Pick<AlertDTO, 'type' | 'params'>): string | null {
  if (alert.type !== 'platform_beam' && alert.type !== 'scale_offline') return null;
  const id = alert.params.scaleId;
  return typeof id === 'string' && id.length > 0 ? id : null;
}

/** Экран весовой с нужными весами. */
export function scaleScreenPath(scaleId: string | null): string {
  return scaleId ? `/scale?scale=${encodeURIComponent(scaleId)}` : '/scale';
}
