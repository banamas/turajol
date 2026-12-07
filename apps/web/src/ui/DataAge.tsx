import { History } from 'lucide-react';
import { useT } from '@/lib/i18n';
import { plantTimeAt, useClock, useLive } from '@/lib/store';
import { useFormat } from '@/lib/useFormat';
import { cn } from './cn';

export interface DataAgeProps {
  /**
   * Реальный момент получения данных (Date.now()-шкала), например dataUpdatedAt запроса.
   * По умолчанию — последний ответ сервера (или время офлайн-копии, если данные из кеша).
   */
  at?: number | null;
  className?: string;
}

/** «данные на 10:42» — по времени завода. Показывайте, когда связи нет и на экране старые данные. */
export function DataAge({ at, className }: DataAgeProps) {
  const t = useT();
  const f = useFormat();
  const clock = useClock();
  const lastFreshAt = useLive((s) => s.lastFreshAt);
  const cachedDataAt = useLive((s) => s.cachedDataAt);
  const realAt = at ?? cachedDataAt ?? lastFreshAt;
  if (realAt === null || realAt === undefined) return null;

  return (
    <span className={cn('inline-flex items-center gap-1.5 whitespace-nowrap', className)}>
      <History aria-hidden="true" className="size-4 shrink-0" />
      {t('common.data.at', { time: f.time(plantTimeAt(clock, realAt)) })}
    </span>
  );
}
