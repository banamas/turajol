import { CircleAlert } from 'lucide-react';
import { useId, type ComponentPropsWithRef, type ReactNode } from 'react';
import { cn } from './cn';

export type TextFieldSize = 'md' | 'lg' | 'xl';

const SIZE: Readonly<Record<TextFieldSize, string>> = {
  md: 'h-11 rounded-xl px-3.5 text-base',
  lg: 'h-14 rounded-xl px-4 text-lg',
  xl: 'h-16 rounded-2xl px-5 text-2xl',
};

export interface TextFieldProps extends Omit<ComponentPropsWithRef<'input'>, 'size'> {
  label: string;
  /** Подсказка под полем (формат, пример). */
  hint?: ReactNode;
  /** Текст ошибки: показывается с иконкой и связывается с полем для диктора. */
  error?: string | null;
  size?: TextFieldSize;
  /** Спрятать подпись визуально (она останется для диктора). */
  hideLabel?: boolean;
  /** Элемент внутри поля слева (иконка, «+7»). */
  leading?: ReactNode;
  /** Элемент внутри поля справа (кнопка «очистить»). */
  trailing?: ReactNode;
}

export function TextField({
  label,
  hint,
  error,
  size = 'md',
  hideLabel = false,
  leading,
  trailing,
  className,
  id,
  ...rest
}: TextFieldProps) {
  const autoId = useId();
  const inputId = id ?? autoId;
  const hintId = `${inputId}-hint`;
  const errorId = `${inputId}-error`;
  const describedBy = [error ? errorId : null, hint ? hintId : null].filter(Boolean).join(' ') || undefined;

  return (
    <div className={cn('flex flex-col gap-1.5', className)}>
      <label htmlFor={inputId} className={cn('font-semibold text-ink', size === 'md' ? 'text-sm' : 'text-base', hideLabel && 'sr-only')}>
        {label}
      </label>
      <div
        className={cn(
          'flex items-center gap-2 border bg-surface text-ink transition-colors focus-within:border-primary',
          error ? 'border-danger' : 'border-line-strong',
          SIZE[size],
        )}
      >
        {leading && <span className="shrink-0 text-ink-muted [&_svg]:size-5">{leading}</span>}
        <input
          id={inputId}
          aria-invalid={error ? true : undefined}
          aria-describedby={describedBy}
          className="h-full min-w-0 flex-1 bg-transparent outline-none placeholder:text-ink-subtle focus-visible:outline-none"
          {...rest}
        />
        {trailing && <span className="shrink-0">{trailing}</span>}
      </div>
      {error && (
        <p id={errorId} className="flex items-center gap-1.5 text-sm font-medium text-danger-ink">
          <CircleAlert aria-hidden="true" className="size-4 shrink-0" />
          {error}
        </p>
      )}
      {hint && (
        <p id={hintId} className="text-sm text-ink-muted">
          {hint}
        </p>
      )}
    </div>
  );
}
