import { Pause } from 'lucide-react';
import { useT } from '@/lib/i18n';
import { useClock, usePlantNow } from '@/lib/store';
import { useFormat } from '@/lib/useFormat';
import { Badge } from './Badge';
import { cn } from './cn';

export interface PlantClockProps {
  showSeconds?: boolean;
  size?: 'sm' | 'md' | 'lg';
  className?: string;
}

const TEXT_SIZE = { sm: 'text-sm', md: 'text-lg', lg: 'text-3xl' } as const;

/**
 * Живые часы завода (виртуальное время демо). Если время ускорено — рядом бейдж «×10»,
 * на паузе — «Пауза»: жюри должно понимать, почему минуты бегут быстро.
 */
export function PlantClock({ showSeconds = true, size = 'md', className }: PlantClockProps) {
  const t = useT();
  const f = useFormat();
  const now = usePlantNow();
  const clock = useClock();
  const speed = clock?.dto.speed ?? 1;
  const paused = clock?.dto.paused ?? false;

  return (
    <span className={cn('inline-flex items-center gap-2', className)}>
      <time
        dateTime={new Date(now).toISOString()}
        title={t('common.topbar.clock')}
        className={cn('font-mono font-semibold tabular-nums', TEXT_SIZE[size])}
      >
        {showSeconds ? f.timeWithSeconds(now) : f.time(now)}
      </time>
      {paused ? (
        <Badge tone="warning" variant="solid" icon={<Pause aria-hidden="true" />}>
          {t('common.state.paused')}
        </Badge>
      ) : (
        speed !== 1 && (
          <Badge tone="brand" variant="solid" title={t('common.topbar.speed', { speed })}>
            ×{f.number(speed, 1)}
          </Badge>
        )
      )}
    </span>
  );
}
