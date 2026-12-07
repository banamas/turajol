import { ArrowDown, ArrowUp, CircleCheck, CircleDashed, Minus, type LucideIcon } from 'lucide-react';
import { useT } from '@/lib/i18n';
import { useFormat } from '@/lib/useFormat';
import { cn } from './cn';
import { Skeleton } from './Skeleton';
import { TONE_SOFT, type Tone } from './tone';

export interface KpiComparison {
  current: number;
  /** Значение «до внедрения» (аудит). */
  baseline: number;
  /** Что лучше: рост (пропускная способность) или снижение (ожидание у ворот). */
  better: 'higher' | 'lower';
}

export interface KpiTarget {
  /** Уже отформатированная цель, например «≥ 80 %». */
  label: string;
  reached: boolean;
}

export interface KpiTileProps {
  label: string;
  /** Уже отформатированное значение: «47», «1 250». */
  value: string;
  unit?: string;
  icon?: LucideIcon;
  hint?: string;
  target?: KpiTarget;
  comparison?: KpiComparison;
  loading?: boolean;
  /** lg — для отчёта на проекторе. */
  size?: 'md' | 'lg';
  className?: string;
}

/** Изменения меньше полупроцента считаем «без изменений», чтобы не дёргать стрелку от шума. */
const FLAT_THRESHOLD_PCT = 0.5;

interface DeltaView {
  pct: number;
  tone: Tone;
  icon: LucideIcon;
}

function describeDelta({ current, baseline, better }: KpiComparison): DeltaView | null {
  if (!Number.isFinite(current) || !Number.isFinite(baseline) || baseline === 0) return null;
  const pct = ((current - baseline) / Math.abs(baseline)) * 100;
  if (Math.abs(pct) < FLAT_THRESHOLD_PCT) return { pct: 0, tone: 'neutral', icon: Minus };
  const improved = better === 'higher' ? pct > 0 : pct < 0;
  return { pct, tone: improved ? 'success' : 'danger', icon: pct > 0 ? ArrowUp : ArrowDown };
}

export function KpiTile({
  label,
  value,
  unit,
  icon: Icon,
  hint,
  target,
  comparison,
  loading = false,
  size = 'md',
  className,
}: KpiTileProps) {
  const t = useT();
  const f = useFormat();
  const delta = comparison ? describeDelta(comparison) : null;

  return (
    <div
      role="group"
      aria-label={label}
      className={cn('flex flex-col gap-2 rounded-2xl border border-line bg-surface p-4 shadow-card', className)}
    >
      <div className="flex items-center gap-2 text-sm font-medium text-ink-muted">
        {Icon && <Icon aria-hidden="true" className="size-4 shrink-0" />}
        <span className="min-w-0 truncate">{label}</span>
      </div>

      {loading ? (
        <Skeleton className={size === 'lg' ? 'h-12 w-32' : 'h-9 w-24'} />
      ) : (
        <p className="flex items-baseline gap-1.5 text-ink">
          <span className={cn('font-display font-extrabold tabular-nums leading-none', size === 'lg' ? 'text-5xl' : 'text-3xl')}>
            {value}
          </span>
          {unit && <span className={cn('font-semibold text-ink-muted', size === 'lg' ? 'text-xl' : 'text-base')}>{unit}</span>}
        </p>
      )}

      {(delta || target) && !loading && (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
          {delta && (
            <span className={cn('inline-flex items-center gap-1 rounded-full px-2 py-0.5 font-semibold', TONE_SOFT[delta.tone])}>
              <delta.icon aria-hidden="true" className="size-3.5" />
              <span className="tabular-nums">{f.percentSigned(delta.pct, 0)}</span>
              <span className="font-normal">{t('common.kpi.vsBaseline')}</span>
            </span>
          )}
          {target && (
            <span
              className={cn('inline-flex items-center gap-1', target.reached ? 'text-success-ink' : 'text-ink-muted')}
              title={t(target.reached ? 'common.kpi.targetReached' : 'common.kpi.targetMissed')}
            >
              {target.reached ? (
                <CircleCheck aria-hidden="true" className="size-4" />
              ) : (
                <CircleDashed aria-hidden="true" className="size-4" />
              )}
              {t('common.kpi.target', { target: target.label })}
              <span className="sr-only">
                {' · '}
                {t(target.reached ? 'common.kpi.targetReached' : 'common.kpi.targetMissed')}
              </span>
            </span>
          )}
        </div>
      )}

      {hint && <p className="text-xs text-ink-subtle">{hint}</p>}
    </div>
  );
}
