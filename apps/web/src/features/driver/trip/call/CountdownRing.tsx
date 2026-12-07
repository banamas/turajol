/**
 * Кольцо обратного отсчёта вызова: дуга убывает, в центре — сколько ещё ждут («8:42» или «12 мин»
 * на ускоренных часах демо, «осталось»). Время вышло — кольцо янтарное, «Время вышло»: водителя
 * не наказываем, а подсказываем, что делать.
 */
import { useT } from '@/lib/i18n';
import { cn } from '@/ui';

const SIZE = 104;
const STROKE = 8;
const R = (SIZE - STROKE) / 2;
const LENGTH = 2 * Math.PI * R;

export interface CountdownRingProps {
  /** Сколько осталось, мс (по часам завода). */
  readonly remainingMs: number;
  /** Сколько всего даётся на подъезд, мс. */
  readonly totalMs: number;
  /** Сколько осталось словами: «8:42» или «12 мин» (useCountdownText). */
  readonly text: string;
}

export function CountdownRing({ remainingMs, totalMs, text }: CountdownRingProps) {
  const t = useT();
  const over = remainingMs <= 0;
  const share = totalMs > 0 ? Math.min(1, Math.max(0, remainingMs / totalMs)) : 0;
  return (
    <div role="timer" aria-label={over ? t('driver.call.over') : `${text} ${t('driver.call.left')}`} className="relative grid size-[104px] shrink-0 place-items-center">
      <svg viewBox={`0 0 ${SIZE} ${SIZE}`} className="absolute inset-0 -rotate-90" aria-hidden="true">
        <circle cx={SIZE / 2} cy={SIZE / 2} r={R} fill="none" stroke="var(--color-surface-3)" strokeWidth={STROKE} />
        <circle
          cx={SIZE / 2}
          cy={SIZE / 2}
          r={R}
          fill="none"
          stroke={over ? 'var(--color-warning)' : 'var(--color-primary)'}
          strokeWidth={STROKE}
          strokeLinecap="round"
          strokeDasharray={LENGTH}
          strokeDashoffset={LENGTH * (1 - share)}
          className="drv-ring-arc"
        />
      </svg>
      <p aria-hidden="true" className="flex flex-col items-center leading-none">
        <span className={cn('d-num font-bold', text.length > 5 ? 'text-xl' : 'text-2xl', over ? 'text-warning-ink' : 'text-ink')}>{text}</span>
        <span className="d-caption mt-1 text-ink-muted">{over ? t('driver.call.over') : t('driver.call.left')}</span>
      </p>
    </div>
  );
}
