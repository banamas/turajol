import type { ComponentPropsWithRef, ReactNode } from 'react';
import { cn } from './cn';

export type IconButtonVariant = 'ghost' | 'secondary' | 'primary' | 'danger' | 'onDark';
export type IconButtonSize = 'sm' | 'md' | 'lg' | 'xl';

const VARIANT: Readonly<Record<IconButtonVariant, string>> = {
  ghost: 'text-ink-muted hover:bg-surface-2 hover:text-ink',
  secondary: 'border border-line-strong bg-surface text-ink hover:bg-surface-2',
  primary: 'bg-primary text-white hover:bg-primary-hover',
  danger: 'bg-danger text-white hover:bg-danger-strong',
  onDark: 'text-white/80 hover:bg-white/10 hover:text-white',
};

const SIZE: Readonly<Record<IconButtonSize, string>> = {
  sm: 'size-9 rounded-lg [&_svg]:size-4',
  md: 'size-11 rounded-xl [&_svg]:size-5',
  lg: 'size-14 rounded-xl [&_svg]:size-6',
  xl: 'size-16 rounded-2xl [&_svg]:size-7',
};

export interface IconButtonProps extends Omit<ComponentPropsWithRef<'button'>, 'children'> {
  icon: ReactNode;
  /** Обязательная подпись: иконка без слов непонятна — текст уходит в aria-label и подсказку. */
  label: string;
  variant?: IconButtonVariant;
  size?: IconButtonSize;
}

export function IconButton({
  icon,
  label,
  variant = 'ghost',
  size = 'md',
  className,
  type = 'button',
  ...rest
}: IconButtonProps) {
  return (
    <button
      type={type}
      aria-label={label}
      title={label}
      className={cn(
        'inline-flex shrink-0 items-center justify-center transition-colors duration-150',
        'disabled:pointer-events-none disabled:opacity-50 [&_svg]:shrink-0',
        VARIANT[variant],
        SIZE[size],
        className,
      )}
      {...rest}
    >
      {icon}
    </button>
  );
}
