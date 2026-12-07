/**
 * Пустое состояние водителя: что здесь будет и что сделать сейчас. Без иллюстраций —
 * иконка 24 px в сером кружке, заголовок и одна строка пояснения.
 */
import type { LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import { cn } from '@/ui';
import { tidy, tidyNode } from '../lib/typography';
import { StatusIcon } from './StatusIcon';

export interface EmptyProps {
  icon?: LucideIcon;
  title: string;
  description?: ReactNode;
  action?: ReactNode;
  /**
   * lead — единственный заголовок экрана («Мой рейс» без рейса): крупно, 22 px. section — под
   * заголовком экрана («История рейсов»): 17 px, чтобы два одинаковых заголовка не стояли подряд.
   */
  size?: 'lead' | 'section';
  className?: string;
}

export function Empty({ icon, title, description, action, size = 'section', className }: EmptyProps) {
  return (
    <div className={cn('flex flex-col items-start gap-3 py-6', className)}>
      {icon && <StatusIcon icon={icon} tone="waiting" />}
      <div className="flex flex-col gap-1">
        <h2 className={size === 'lead' ? 'd-title' : 'd-heading'}>{tidy(title)}</h2>
        {description && <div className="text-ink-muted">{tidyNode(description)}</div>}
      </div>
      {action}
    </div>
  );
}
