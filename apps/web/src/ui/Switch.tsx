import { useId, type ReactNode } from 'react';
import { cn } from './cn';

export interface SwitchProps {
  checked: boolean;
  onChange: (checked: boolean) => void;
  label: ReactNode;
  description?: ReactNode;
  disabled?: boolean;
  size?: 'md' | 'lg';
  className?: string;
}

/** Переключатель «вкл/выкл» с подписью; щёлкать можно и по подписи. */
export function Switch({ checked, onChange, label, description, disabled = false, size = 'md', className }: SwitchProps) {
  const id = useId();
  const descriptionId = useId();
  const large = size === 'lg';
  return (
    <div className={cn('flex items-start gap-3', disabled && 'opacity-50', className)}>
      <button
        id={id}
        type="button"
        role="switch"
        aria-checked={checked}
        aria-describedby={description ? descriptionId : undefined}
        disabled={disabled}
        onClick={() => onChange(!checked)}
        className={cn(
          'relative inline-flex shrink-0 items-center rounded-full transition-colors duration-150',
          large ? 'h-9 w-16' : 'h-6 w-11',
          checked ? 'bg-success-strong' : 'bg-line-strong',
        )}
      >
        <span
          aria-hidden="true"
          className={cn(
            'inline-block rounded-full bg-white shadow transition-transform duration-150',
            large ? 'size-7' : 'size-5',
            checked ? (large ? 'translate-x-8.5' : 'translate-x-5.5') : 'translate-x-0.5',
          )}
        />
      </button>
      <div className="min-w-0">
        <label htmlFor={id} className={cn('cursor-pointer font-medium text-ink', large ? 'text-lg' : 'text-sm')}>
          {label}
        </label>
        {description && (
          <p id={descriptionId} className="text-sm text-ink-muted">
            {description}
          </p>
        )}
      </div>
    </div>
  );
}
