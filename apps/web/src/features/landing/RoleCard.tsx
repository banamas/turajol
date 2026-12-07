import { ArrowRight, type LucideIcon } from 'lucide-react';
import { Link } from 'react-router';
import { cn } from '@/ui';

export interface RoleCardProps {
  to: string;
  icon: LucideIcon;
  title: string;
  description: string;
  /** Главная роль (водитель) — янтарный акцент. */
  featured?: boolean;
}

export function RoleCard({ to, icon: Icon, title, description, featured = false }: RoleCardProps) {
  return (
    <Link
      to={to}
      className={cn(
        'group flex h-full items-start gap-4 rounded-2xl border bg-surface p-4 text-ink shadow-card transition-[box-shadow,border-color,transform] duration-150',
        'hover:shadow-raised motion-safe:hover:-translate-y-0.5',
        featured ? 'border-amber ring-2 ring-amber/40' : 'border-line hover:border-line-strong',
      )}
    >
      <span
        aria-hidden="true"
        className={cn(
          'grid size-12 shrink-0 place-items-center rounded-xl',
          featured ? 'bg-amber text-navy' : 'bg-primary-soft text-primary-ink',
        )}
      >
        <Icon className="size-6" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="flex items-center gap-2 text-lg font-bold">
          {title}
          <ArrowRight
            aria-hidden="true"
            className="size-4 text-ink-subtle transition-transform group-hover:translate-x-0.5"
          />
        </span>
        <span className="mt-1 block text-sm text-ink-muted">{description}</span>
      </span>
    </Link>
  );
}
