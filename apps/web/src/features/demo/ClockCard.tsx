/**
 * Часы демо-дня: крупное время завода, скорость ×1…×120, пауза и прыжки вперёд.
 * На ×10 минута проходит за 6 секунд — жюри видит день завода за несколько минут.
 */
import { HOUR, MINUTE } from '@tz/shared';
import { FastForward, Pause, Play } from 'lucide-react';
import { useT } from '@/lib/i18n';
import { getPlantNow, useClock, usePlantNow } from '@/lib/store';
import { useFormat } from '@/lib/useFormat';
import { Button, cn } from '@/ui';
import type { DemoActions } from './useDemoActions';

const SPEEDS = [1, 10, 30, 60, 120] as const;
const JUMPS = [
  { ms: 30 * MINUTE, key: 'demo.clock.jump30' },
  { ms: HOUR, key: 'demo.clock.jump60' },
] as const;

export function ClockCard({ actions }: { actions: DemoActions }) {
  const t = useT();
  const f = useFormat();
  const now = usePlantNow(250);
  const clock = useClock();
  const speed = clock?.dto.speed ?? 1;
  const paused = clock?.dto.paused ?? false;
  const busy = actions.clock.isPending;

  return (
    <section
      aria-labelledby="demo-clock-title"
      className="on-dark flex flex-col gap-4 rounded-2xl bg-navy p-5 text-white shadow-card"
    >
      <div className="flex items-baseline justify-between gap-3">
        <h2 id="demo-clock-title" className="text-sm font-bold uppercase tracking-wide text-white/70">
          {t('demo.clock.title')}
        </h2>
        <span className="text-sm text-white/70">{f.date(now)}</span>
      </div>
      <time
        dateTime={new Date(now).toISOString()}
        className="font-mono text-6xl font-bold tabular-nums sm:text-7xl"
      >
        {f.timeWithSeconds(now)}
      </time>
      <p className={cn('font-semibold', paused ? 'text-amber' : 'text-white/80')}>
        {paused ? t('demo.clock.paused') : t('demo.clock.running', { speed: f.number(speed, 1) })}
      </p>

      <div role="group" aria-label={t('demo.clock.speed')} className="grid grid-cols-5 gap-2">
        {SPEEDS.map((value) => {
          const active = !paused && speed === value;
          return (
            <button
              key={value}
              type="button"
              aria-pressed={active}
              disabled={busy}
              onClick={() => actions.clock.mutate({ speed: value, paused: false })}
              className={cn(
                'h-14 rounded-xl font-mono text-xl font-bold transition-colors disabled:opacity-60',
                active ? 'bg-amber text-navy' : 'bg-white/10 text-white hover:bg-white/20',
              )}
            >
              ×{value}
            </button>
          );
        })}
      </div>

      <div className="grid grid-cols-2 gap-2">
        <Button
          className="col-span-2"
          variant={paused ? 'accent' : 'secondary'}
          size="lg"
          icon={paused ? <Play aria-hidden="true" /> : <Pause aria-hidden="true" />}
          disabled={busy}
          onClick={() => actions.clock.mutate({ paused: !paused })}
        >
          {paused ? t('demo.clock.play') : t('demo.clock.pause')}
        </Button>
        {JUMPS.map((jump) => (
          <Button
            key={jump.ms}
            variant="secondary"
            size="lg"
            icon={<FastForward aria-hidden="true" />}
            disabled={busy}
            onClick={() => actions.clock.mutate({ jumpToMs: getPlantNow() + jump.ms })}
          >
            {t(jump.key)}
          </Button>
        ))}
      </div>
    </section>
  );
}
