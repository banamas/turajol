import type { LucideIcon } from 'lucide-react';
import { cn } from '@/ui';
import { STATUS_SOFT, STATUS_TEXT, type StatusTone } from './tone';

export interface StatusIconProps {
  icon: LucideIcon;
  tone: StatusTone;
  /** md — 48 px (пустые состояния), sm — 40 px (рядом с крупным статусом, чтобы ему хватило строки). */
  size?: 'md' | 'sm';
  className?: string;
}

/** Иконка статуса в кружке цвета статуса; сама иконка — 24 px. */
export function StatusIcon({ icon: Icon, tone, size = 'md', className }: StatusIconProps) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        'grid shrink-0 place-items-center rounded-full',
        size === 'md' ? 'size-12' : 'size-10',
        STATUS_SOFT[tone],
        STATUS_TEXT[tone],
        className,
      )}
    >
      <Icon className="size-6" />
    </span>
  );
}
