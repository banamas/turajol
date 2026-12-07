/**
 * «На сколько хватит» с округлением по смыслу: больше двух суток — в сутках («2,5 сут»),
 * больше 10 часов — целыми часами («46 ч»), меньше — часы и минуты («4 ч 20 мин»).
 */
import { HOUR } from '@tz/shared';
import { useCallback } from 'react';
import { useT } from '@/lib/i18n';
import { useFormat } from '@/lib/useFormat';

export function useHorizon(): (hours: number) => string {
  const t = useT();
  const f = useFormat();
  return useCallback(
    (hours: number) => {
      if (hours >= 48) return t('dispatcher.stock.days', { days: f.number(hours / 24, 1) });
      if (hours >= 10) return t('dispatcher.stock.hours', { hours: String(Math.round(hours)) });
      return f.duration(hours * HOUR);
    },
    [t, f],
  );
}
