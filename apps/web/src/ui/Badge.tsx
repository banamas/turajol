import type { ReactNode } from 'react';
import { cn } from './cn';
import { TONE_SOFT, TONE_SOLID, type Tone } from './tone';

export interface BadgeProps {
  tone?: Tone;
  /** soft — плашка-метка; solid — счётчик, который должен бросаться в глаза. */
  variant?: 'soft' | 'solid';
  icon?: ReactNode;
  title?: string;
  className?: string;
  children: ReactNode;
}

/** Короткая метка или счётчик: «×10», «3», «Демо». Для статусов — StatusPill. */
export function Badge({ tone = 'neutral', variant = 'soft', icon, title, className, children }: BadgeProps) {
  return (
    <span
      title={title}
      className={cn(
        'inline-flex h-6 shrink-0 items-center gap-1 whitespace-nowrap rounded-full px-2 text-xs font-bold tabular-nums [&_svg]:size-3.5',
        variant === 'solid' ? TONE_SOLID[tone] : TONE_SOFT[tone],
        className,
      )}
    >
      {icon}
      {children}
    </span>
  );
}
