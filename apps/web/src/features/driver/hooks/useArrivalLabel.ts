/**
 * «Приедете 09:25–09:40» — прогноз прибытия диапазоном, округлённым до 5 мин (или «≈ 09:30»,
 * если диапазон схлопнулся). Один и тот же текст на карточке рейса и на экране вождения.
 */
import type { VisitDTO } from '@tz/shared';
import { useCallback } from 'react';
import { useT } from '@/lib/i18n';
import { useFormat } from '@/lib/useFormat';
import { arrivalRange } from '../model/arrival';

export function useArrivalLabel(): (eta: Pick<VisitDTO['eta'], 'p10At' | 'p90At'>) => string | null {
  const t = useT();
  const f = useFormat();
  return useCallback(
    ({ p10At, p90At }) => {
      if (p10At === null || p90At === null) return null;
      const range = arrivalRange(p10At, p90At);
      return range.kind === 'point'
        ? t('driver.facts.arrivalAbout', { time: f.time(range.at) })
        : t('driver.facts.arrivalRange', { from: f.time(range.from), to: f.time(range.to) });
    },
    [t, f],
  );
}
