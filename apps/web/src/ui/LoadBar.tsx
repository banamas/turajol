import { useT } from '@/lib/i18n';
import { cn } from './cn';
import { TONE_FILL, TONE_TEXT, type Tone } from './tone';

export type LoadLevel = 'low' | 'medium' | 'high' | 'full';

/** Уровень загрузки окна: до 50% — свободно, до 85% — средне, ниже 100% — почти заполнено. */
export function loadLevel(booked: number, capacity: number): LoadLevel {
  if (capacity <= 0 || booked >= capacity) return 'full';
  const ratio = booked / capacity;
  if (ratio < 0.5) return 'low';
  if (ratio < 0.85) return 'medium';
  return 'high';
}

export const LOAD_LEVEL_TONE: Readonly<Record<LoadLevel, Tone>> = {
  low: 'success',
  medium: 'info',
  high: 'warning',
  full: 'danger',
};

/** Сегменты рисуем поштучно, пока их немного (машины в окне); больше — сплошной полосой. */
const MAX_SEGMENTS = 12;

const HEIGHT = { sm: 'h-1.5', md: 'h-2.5', lg: 'h-4' } as const;

export interface LoadBarProps {
  booked: number;
  capacity: number;
  size?: keyof typeof HEIGHT;
  /** Подпись «4 из 6 · Средняя загрузка». По умолчанию — показывать. */
  showLabel?: boolean;
  /** Своя подпись вместо стандартной (например, «2 места»). */
  label?: string;
  className?: string;
}

export function LoadBar({ booked, capacity, size = 'md', showLabel = true, label, className }: LoadBarProps) {
  const t = useT();
  const level = loadLevel(booked, capacity);
  const tone = LOAD_LEVEL_TONE[level];
  const text = label ?? `${t('common.loadBar.count', { booked, capacity })} · ${t(`common.loadBar.${level}`)}`;
  const segmented = capacity > 0 && capacity <= MAX_SEGMENTS;
  const ratio = capacity > 0 ? Math.min(1, booked / capacity) : 1;

  return (
    <div
      role="meter"
      aria-valuemin={0}
      aria-valuemax={Math.max(capacity, 0)}
      aria-valuenow={Math.min(booked, Math.max(capacity, 0))}
      aria-valuetext={text}
      className={cn('flex flex-col gap-1', className)}
    >
      {segmented ? (
        <div className={cn('flex gap-1', HEIGHT[size])} aria-hidden="true">
          {Array.from({ length: capacity }, (_, index) => (
            <span
              key={index}
              className={cn('flex-1 rounded-full', index < booked ? TONE_FILL[tone] : 'bg-surface-3')}
            />
          ))}
        </div>
      ) : (
        <div className={cn('overflow-hidden rounded-full bg-surface-3', HEIGHT[size])} aria-hidden="true">
          <div className={cn('h-full rounded-full', TONE_FILL[tone])} style={{ width: `${ratio * 100}%` }} />
        </div>
      )}
      {showLabel && <span className={cn('text-sm font-medium', TONE_TEXT[tone])}>{text}</span>}
    </div>
  );
}
