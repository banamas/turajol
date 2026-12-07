/**
 * Время и окно «как сказал бы человек»: сегодня — без дня («09:45», «10:30–11:00»),
 * в другой день — с днём («завтра, 09:45»). Иначе «окно 07:00–07:30» на завтра читается как сегодняшнее.
 */
import { useMemo } from 'react';
import { useT } from '@/lib/i18n';
import { getPlantNow } from '@/lib/store';
import { useFormat } from '@/lib/useFormat';

export interface MomentFormat {
  moment(ms: number): string;
  window(startMs: number, endMs: number): string;
}

export function useMoment(): MomentFormat {
  const t = useT();
  const f = useFormat();
  return useMemo(() => {
    const dayOf = (ms: number) => {
      const now = getPlantNow();
      const day = f.dayLabel(ms, now);
      return day === f.dayLabel(now, now) ? null : day;
    };
    return {
      moment: (ms) => (dayOf(ms) === null ? f.time(ms) : f.dateTime(ms, getPlantNow())),
      window: (startMs, endMs) => {
        const window = f.window(startMs, endMs);
        const day = dayOf(startMs);
        return day === null ? window : t('driver.common.windowOn', { day, window });
      },
    };
  }, [t, f]);
}
