import type { LucideIcon } from 'lucide-react';
import { cn } from './cn';
import { TONE_FILL, TONE_SOFT, TONE_SOLID, type Tone } from './tone';

export type StatusPillSize = 'sm' | 'md' | 'lg' | 'xl';

const SIZE: Readonly<Record<StatusPillSize, string>> = {
  sm: 'h-6 gap-1 px-2 text-xs [&_svg]:size-3.5',
  md: 'h-8 gap-1.5 px-3 text-sm [&_svg]:size-4',
  lg: 'h-11 gap-2 px-4 text-base [&_svg]:size-5',
  xl: 'min-h-14 gap-3 px-5 py-2 text-xl [&_svg]:size-7',
};

export interface StatusPillProps {
  tone: Tone;
  /** Иконка обязательна по смыслу: статус = цвет + иконка + слово. */
  icon: LucideIcon;
  label: string;
  size?: StatusPillSize;
  /** solid — для главного статуса на экране водителя. */
  variant?: 'soft' | 'solid';
  /** Пульсирующая точка «идёт сейчас». */
  live?: boolean;
  className?: string;
}

export function StatusPill({ tone, icon: Icon, label, size = 'md', variant = 'soft', live = false, className }: StatusPillProps) {
  return (
    <span
      className={cn(
        'inline-flex max-w-full items-center rounded-full font-semibold leading-tight [&_svg]:shrink-0',
        variant === 'solid' ? TONE_SOLID[tone] : TONE_SOFT[tone],
        SIZE[size],
        className,
      )}
    >
      <Icon aria-hidden="true" />
      <span className="min-w-0">{label}</span>
      {live && (
        <span
          aria-hidden="true"
          className={cn('size-2 shrink-0 rounded-full motion-safe:animate-live-dot', variant === 'solid' ? 'bg-current' : TONE_FILL[tone])}
        />
      )}
    </span>
  );
}
