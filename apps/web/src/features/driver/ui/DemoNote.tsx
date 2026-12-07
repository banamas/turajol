/**
 * Демо-подсказка — только маленькой плашкой «Демо» и одной строкой, там, где без неё не обойтись
 * (код из SMS, виртуальный GPS). Служебных пометок «(демо)» в текстах водителя нет.
 */
import type { ReactNode } from 'react';
import { useT } from '@/lib/i18n';
import { cn } from '@/ui';

export function DemoBadge({ className }: { className?: string }) {
  const t = useT();
  return (
    <span
      className={cn(
        'inline-flex shrink-0 items-center rounded-full bg-warning-soft px-2 py-0.5 text-[11px] font-bold uppercase leading-4 tracking-wide text-warning-ink',
        className,
      )}
    >
      {t('driver.common.demo')}
    </span>
  );
}

export function DemoNote({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <p className={cn('d-caption flex items-start gap-2 text-ink-muted', className)}>
      <DemoBadge className="mt-px" />
      <span className="min-w-0">{children}</span>
    </p>
  );
}
