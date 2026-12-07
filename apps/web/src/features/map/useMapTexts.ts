/**
 * Тексты для карты на языке интерфейса: живые подписи (вес, стоянка, шлагбаум),
 * подсказки кнопок MapLibre. Без «≈» и прочих символов, которых нет в шрифтах карты.
 */
import { MINUTE } from '@tz/shared';
import { useMemo } from 'react';
import { useT } from '@/lib/i18n';
import { useFormat } from '@/lib/useFormat';
import type { GateLook } from './engine/liveData';
import type { MapTexts } from './engine/MapController';

export function useMapTexts(siteName: string): MapTexts {
  const t = useT();
  const f = useFormat();
  return useMemo(
    (): MapTexts => ({
      siteName,
      plate: (plate) => f.plate(plate),
      weighbridge: (featureName, scale) => {
        // Название — как на остальных экранах («Весовая №1»), а не как подписан объект генплана.
        const name = scale ? f.text(scale.name) : featureName;
        if (!scale || !scale.online) return t('map.live.scaleOffline', { name });
        if (scale.visitId === null || scale.kg < 500) return t('map.live.scaleFree', { name });
        return t('map.live.scaleWeight', { name, kg: f.kg(scale.kg) });
      },
      parking: (occupied, total) => t('map.live.parking', { occupied, total }),
      gate: (look: GateLook | null) => (look ? t(`map.live.gate.${look}`) : t('map.live.gateUnknown')),
      hold: (count) => t('map.live.hold', { count }),
      originFacts: (lengthKm, minutes) => t('map.origin', { km: f.number(lengthKm), duration: f.duration(minutes * MINUTE) }),
    }),
    [t, f, siteName],
  );
}

/** Подсказки встроенных кнопок MapLibre (масштаб, компас). */
export function useMapLocale(): Record<string, string> {
  const t = useT();
  return useMemo(
    () => ({
      'NavigationControl.ZoomIn': t('map.controls.zoomIn'),
      'NavigationControl.ZoomOut': t('map.controls.zoomOut'),
      'NavigationControl.ResetBearing': t('map.controls.resetNorth'),
      'ScaleControl.Meters': t('map.controls.meters'),
      'ScaleControl.Kilometers': t('map.controls.kilometers'),
    }),
    [t],
  );
}
