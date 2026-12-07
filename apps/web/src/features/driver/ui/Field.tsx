/**
 * Поле ввода водителя: подпись сверху, поле 56 px, скругление 10 px, ошибка — красной строкой
 * с иконкой под полем (не только цветом рамки).
 */
import { CircleAlert } from 'lucide-react';
import { useId, type ComponentPropsWithRef, type ReactNode } from 'react';
import { cn } from '@/ui';

export interface TextInputProps extends Omit<ComponentPropsWithRef<'input'>, 'size'> {
  label: string;
  hint?: ReactNode;
  error?: string | null;
  /** Внутри поля слева: «+7». */
  leading?: ReactNode;
  /** Крупные цифры (телефон, код из SMS). */
  numeric?: boolean;
}

export function TextInput({ label, hint, error, leading, numeric = false, className, id, ...rest }: TextInputProps) {
  const autoId = useId();
  const inputId = id ?? autoId;
  const hintId = `${inputId}-hint`;
  const errorId = `${inputId}-error`;
  const describedBy = [error ? errorId : null, hint ? hintId : null].filter(Boolean).join(' ') || undefined;
  return (
    <div className={cn('flex flex-col gap-2', className)}>
      <label htmlFor={inputId} className="d-caption font-semibold text-ink">
        {label}
      </label>
      <div
        className={cn(
          'flex h-14 items-center gap-2 rounded-[10px] border bg-surface px-4 transition-[border-color,box-shadow]',
          'focus-within:border-primary focus-within:shadow-[0_0_0_3px_var(--color-primary-soft)]',
          error ? 'border-danger' : 'border-line-strong',
        )}
      >
        {leading && <span className="d-num shrink-0 text-xl font-semibold text-ink-muted">{leading}</span>}
        <input
          id={inputId}
          aria-invalid={error ? true : undefined}
          aria-describedby={describedBy}
          className={cn(
            'h-full min-w-0 flex-1 bg-transparent text-ink outline-none placeholder:text-ink-subtle focus-visible:outline-none',
            numeric ? 'd-num text-xl font-semibold tracking-wide placeholder:font-normal' : 'd-body',
          )}
          {...rest}
        />
      </div>
      {error && (
        <p id={errorId} className="d-caption flex items-center gap-1.5 font-medium text-danger-ink">
          <CircleAlert aria-hidden="true" className="size-4 shrink-0" />
          {error}
        </p>
      )}
      {hint && (
        <p id={hintId} className="d-caption text-ink-muted">
          {hint}
        </p>
      )}
    </div>
  );
}
