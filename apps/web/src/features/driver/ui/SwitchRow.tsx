/**
 * Строка-переключатель в списке настроек: подпись и пояснение слева, тумблер справа.
 * Нажимать можно на всю строку. Включено — цвет бренда (а не зелёный): один акцент на экран.
 */
import { useId, type ReactNode } from 'react';
import { cn } from '@/ui';

export interface SwitchRowProps {
  checked: boolean;
  onChange: (checked: boolean) => void;
  title: ReactNode;
  subtitle?: ReactNode;
}

export function SwitchRow({ checked, onChange, title, subtitle }: SwitchRowProps) {
  const titleId = useId();
  const subtitleId = useId();
  return (
    <li>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        aria-labelledby={titleId}
        aria-describedby={subtitle ? subtitleId : undefined}
        onClick={() => onChange(!checked)}
        className="flex min-h-14 w-full items-center gap-3 px-4 py-3 text-left transition-colors hover:bg-surface-2"
      >
        <span className="flex min-w-0 flex-1 flex-col">
          <span id={titleId} className="d-body font-medium">
            {title}
          </span>
          {subtitle && (
            <span id={subtitleId} className="d-caption text-ink-muted">
              {subtitle}
            </span>
          )}
        </span>
        <span
          aria-hidden="true"
          className={cn(
            'relative inline-flex h-7 w-12 shrink-0 items-center rounded-full transition-colors duration-150',
            checked ? 'bg-primary' : 'bg-line-strong',
          )}
        >
          <span
            className={cn(
              'inline-block size-6 rounded-full bg-white shadow-sm transition-transform duration-150',
              checked ? 'translate-x-[1.375rem]' : 'translate-x-0.5',
            )}
          />
        </span>
      </button>
    </li>
  );
}
