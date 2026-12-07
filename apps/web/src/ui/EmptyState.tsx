import type { LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import { cn } from './cn';

export interface EmptyStateProps {
  icon?: LucideIcon;
  title: string;
  description?: ReactNode;
  /** Кнопка следующего шага: пустой экран не должен быть тупиком. */
  action?: ReactNode;
  size?: 'md' | 'lg';
  className?: string;
}

export function EmptyState({ icon: Icon, title, description, action, size = 'md', className }: EmptyStateProps) {
  return (
    <div className={cn('flex flex-col items-center justify-center gap-3 text-center', size === 'lg' ? 'px-6 py-16' : 'px-4 py-10', className)}>
      {Icon && (
        <span className={cn('grid place-items-center rounded-2xl bg-surface-2 text-ink-muted', size === 'lg' ? 'size-20' : 'size-14')}>
          <Icon aria-hidden="true" className={size === 'lg' ? 'size-10' : 'size-7'} />
        </span>
      )}
      <h2 className={cn('font-bold text-ink', size === 'lg' ? 'text-2xl' : 'text-lg')}>{title}</h2>
      {description && <div className="max-w-md text-ink-muted">{description}</div>}
      {action && <div className="mt-2 flex flex-wrap justify-center gap-3">{action}</div>}
    </div>
  );
}
