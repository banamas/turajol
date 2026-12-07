import type { LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import { cn } from '@/ui';

/** Раздел карточки рейса: заголовок с иконкой и содержимое. */
export function DrawerSection({ icon: Icon, title, children, className }: { icon: LucideIcon; title: string; children: ReactNode; className?: string }) {
  return (
    <section className={cn('flex flex-col gap-2 border-t border-line py-3 first:border-t-0 first:pt-0', className)}>
      <h3 className="flex items-center gap-2 text-sm font-bold uppercase tracking-wide text-ink-muted">
        <Icon aria-hidden="true" className="size-4" />
        {title}
      </h3>
      {children}
    </section>
  );
}

/** Пары «название — значение» в две колонки. */
export function FactList({ children }: { children: ReactNode }) {
  return <dl className="grid grid-cols-[minmax(7rem,auto)_minmax(0,1fr)] gap-x-4 gap-y-1.5 text-sm">{children}</dl>;
}

export function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <>
      <dt className="text-ink-muted">{label}</dt>
      <dd className="min-w-0 font-medium text-ink">{children}</dd>
    </>
  );
}
