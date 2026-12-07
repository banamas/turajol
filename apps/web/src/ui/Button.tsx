import type { ComponentPropsWithRef, ReactNode } from 'react';
import { Link, type LinkProps } from 'react-router';
import { cn } from './cn';
import { Spinner, type SpinnerSize } from './Spinner';

export type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger' | 'success' | 'accent';
/** xl — для водителя: не ниже 64 px, крупный текст, удобно в перчатках. */
export type ButtonSize = 'sm' | 'md' | 'lg' | 'xl';

const VARIANT: Readonly<Record<ButtonVariant, string>> = {
  primary: 'bg-primary text-white shadow-sm hover:bg-primary-hover active:bg-primary-strong',
  secondary: 'border border-line-strong bg-surface text-ink shadow-sm hover:bg-surface-2 active:bg-surface-3',
  ghost: 'bg-transparent text-ink hover:bg-surface-2 active:bg-surface-3',
  danger: 'bg-danger text-white shadow-sm hover:bg-danger-strong',
  success: 'bg-success-strong text-white shadow-sm hover:brightness-95 active:brightness-90',
  accent: 'bg-amber text-navy shadow-sm hover:bg-amber-hover',
};

const SIZE: Readonly<Record<ButtonSize, string>> = {
  sm: 'h-9 gap-1.5 rounded-lg px-3 text-sm [&_svg]:size-4',
  md: 'h-11 gap-2 rounded-xl px-4 text-[0.9375rem] [&_svg]:size-5',
  lg: 'min-h-14 gap-2.5 rounded-xl px-6 py-2 text-lg [&_svg]:size-6',
  xl: 'min-h-16 gap-3 rounded-2xl px-7 py-3 text-xl [&_svg]:size-7',
};

const SPINNER_SIZE: Readonly<Record<ButtonSize, SpinnerSize>> = { sm: 'sm', md: 'sm', lg: 'md', xl: 'md' };

export interface ButtonStyleOptions {
  variant?: ButtonVariant;
  size?: ButtonSize;
  /** Во всю ширину контейнера. */
  block?: boolean;
  className?: string;
}

/** Классы кнопки — чтобы ссылка или <label> выглядели как кнопка. */
export function buttonClasses({ variant = 'primary', size = 'md', block = false, className }: ButtonStyleOptions = {}) {
  return cn(
    'inline-flex select-none items-center justify-center text-center font-semibold leading-tight',
    'transition-[background-color,filter,box-shadow,transform] duration-150 motion-safe:active:translate-y-px',
    'disabled:pointer-events-none disabled:opacity-50 disabled:shadow-none aria-disabled:pointer-events-none aria-disabled:opacity-50',
    '[&_svg]:shrink-0',
    VARIANT[variant],
    SIZE[size],
    block && 'w-full',
    className,
  );
}

export interface ButtonProps extends ComponentPropsWithRef<'button'>, Omit<ButtonStyleOptions, 'className'> {
  /** Иконка слева, например <Truck />. */
  icon?: ReactNode;
  iconRight?: ReactNode;
  /** Идёт действие: кнопка заблокирована, вместо иконки — спиннер. */
  loading?: boolean;
}

export function Button({
  variant,
  size = 'md',
  block,
  icon,
  iconRight,
  loading = false,
  disabled,
  className,
  children,
  type = 'button',
  ...rest
}: ButtonProps) {
  return (
    <button
      type={type}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      className={buttonClasses({ variant, size, block, className })}
      {...rest}
    >
      {loading ? <Spinner size={SPINNER_SIZE[size]} /> : icon}
      {children}
      {iconRight}
    </button>
  );
}

export interface ButtonLinkProps extends LinkProps, Omit<ButtonStyleOptions, 'className'> {
  icon?: ReactNode;
  iconRight?: ReactNode;
}

/** Ссылка внутри приложения, которая выглядит как кнопка. */
export function ButtonLink({ variant, size, block, icon, iconRight, className, children, ...rest }: ButtonLinkProps) {
  return (
    <Link className={buttonClasses({ variant, size, block, className })} {...rest}>
      {icon}
      {children}
      {iconRight}
    </Link>
  );
}
