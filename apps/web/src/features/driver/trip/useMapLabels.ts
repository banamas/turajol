/**
 * Подписи меток на карте рейса на языке водителя: завод, откуда рейс и цель на заводе
 * («Место 14», «Весовая №1», «Полоса «По записи»», «Выезд»).
 */
import type { VisitDTO } from '@tz/shared';
import { useMemo } from 'react';
import { useBootstrap } from '@/lib/bootstrap';
import { useT } from '@/lib/i18n';
import { usePointName } from '../hooks/useVisitView';
import type { TripScene } from '../model/tripScene';
import type { MapLabels } from './map/LazyDriverMap';

/** Заглушка для хука без рейса: из неё ничего не показывается. */
const PLACEHOLDER = { pointId: null, materialId: '' } as unknown as VisitDTO;

export function useMapLabels(visit: VisitDTO | null, scene: TripScene | null): MapLabels {
  const t = useT();
  const { plantName, supplierName, scaleName } = useBootstrap();
  // Хук вызывается всегда (правила React); без рейса подпись места разгрузки не нужна.
  const pointName = usePointName(visit ?? PLACEHOLDER);
  const target = scene?.target ?? null;
  const stall = scene?.stall ?? null;
  let targetLabel: string | null = null;
  if (target && visit) {
    switch (target.kind) {
      case 'stall':
        targetLabel = stall ? t('driver.map.target.stall', { number: String(stall.number) }) : null;
        break;
      case 'parking':
        targetLabel = t('driver.plan.parking');
        break;
      case 'lane':
        targetLabel = t('driver.map.target.lane');
        break;
      case 'scale':
        targetLabel = visit.weighbridgeId ? scaleName(visit.weighbridgeId) : t('driver.map.target.scale');
        break;
      case 'bay':
        targetLabel = pointName || null;
        break;
      case 'exit':
        targetLabel = t('driver.map.target.exit');
        break;
      case 'hold':
        targetLabel = t('driver.map.target.hold');
        break;
    }
  }
  const plant = plantName();
  const origin = visit?.supplierId ? supplierName(visit.supplierId) : null;
  return useMemo(() => ({ plant, origin, target: targetLabel }), [plant, origin, targetLabel]);
}
