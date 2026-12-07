/**
 * Раздел правой панели: заголовок-вопрос («Требует решения», «Кто следующий»…) со счётчиком
 * и содержимое. Панель прокручивается целиком — разделы не прячут друг друга.
 */
import type { LucideIcon } from 'lucide-react';
import { useId, type ReactNode } from 'react';
import { cn } from '@/ui';

export interface SectionProps {
  icon: LucideIcon;
  title: string;
  /** Счётчик или короткий итог справа от заголовка. */
  meta?: ReactNode;
  actions?: ReactNode;
  className?: string;
  children: ReactNode;
}

export function Section({ icon: Icon, title, meta, actions, className, children }: SectionProps) {
  const titleId = useId();
  return (
    <section aria-labelledby={titleId} className={cn('border-b border-line last:border-b-0', className)}>
      <header className="sticky top-0 z-10 flex min-h-10 items-center gap-2 border-b border-line/70 bg-surface/95 px-3.5 py-1.5 backdrop-blur-sm">
        <Icon aria-hidden="true" className="size-4.5 shrink-0 text-primary" />
        <h2 id={titleId} className="min-w-0 truncate text-[0.9375rem] font-bold leading-tight">
          {title}
        </h2>
        {meta && <div className="flex shrink-0 items-center gap-1.5">{meta}</div>}
        {actions && <div className="ml-auto flex shrink-0 items-center gap-1">{actions}</div>}
      </header>
      {children}
    </section>
  );
}
