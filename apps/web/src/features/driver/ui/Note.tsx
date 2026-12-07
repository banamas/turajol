/**
 * Подпись с иконкой — одна спокойная строка под блоком: обещание «место за вами», геолокация,
 * «данные на 10:42». Серая: это пояснение, а не статус — цветной акцент на экране один.
 */
import type { LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import { cn } from '@/ui';
import { tidyNode } from '../lib/typography';

export interface NoteProps {
  icon?: LucideIcon;
  children: ReactNode;
  className?: string;
}

export function Note({ icon: Icon, children, className }: NoteProps) {
  return (
    <p className={cn('d-caption flex items-start gap-2 text-ink-muted', className)}>
      {Icon && <Icon aria-hidden="true" className="mt-px size-[1.125rem] shrink-0" />}
      <span className="min-w-0">{tidyNode(children)}</span>
    </p>
  );
}
