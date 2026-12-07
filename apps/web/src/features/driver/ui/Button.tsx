/**
 * Кнопки водителя. Главная — заливка бренда во всю ширину внизу экрана (56 px), вторичная — белая
 * с рамкой (48 px), «ссылка» — текст цвета бренда без рамки. Скругление 10 px, текст 17 semibold,
 * иконка 24 px слева. Касание — не меньше 48 × 48.
 */
import type { ComponentPropsWithRef, ReactNode } from 'react';
import { Link, type LinkProps } from 'react-router';
import { cn, Spinner } from '@/ui';

export type DButtonVariant = 'primary' | 'secondary' | 'danger' | 'link';
/** main — главное действие экрана (56 px); regular — вторичное (48 px). */
export type DButtonSize = 'main' | 'regular';

const VARIANT: Readonly<Record<DButtonVariant, string>> = {
  primary:
    'bg-primary text-[color:var(--d-on-primary)] hover:bg-primary-hover active:bg-primary-strong',
  secondary: 'border border-line-strong bg-surface text-ink hover:bg-surface-2 active:bg-surface-3',
  danger: 'bg-danger text-[color:var(--d-on-danger)] hover:bg-danger-strong',
  link: 'text-primary-ink hover:bg-primary-soft active:bg-primary-soft',
};

const SIZE: Readonly<Record<DButtonSize, string>> = {
  main: 'min-h-14 px-5 py-3',
  regular: 'min-h-12 px-4 py-2.5',
};

/**
 * «Ссылка» — текст без рамки: поля 8 px и такой же отрицательный отступ, чтобы текст стоял ровно
 * по краю содержимого, а подсветка нажатия выходила за него. Отступы задаём здесь, а не снаружи:
 * cn — это clsx без слияния, и px-2 снаружи не перебил бы px-4 размера.
 */
const LINK_BOX = 'min-h-12 -mx-2 px-2 py-2.5';

export interface DButtonStyle {
  variant?: DButtonVariant;
  size?: DButtonSize;
  block?: boolean;
  className?: string;
}

export function dButtonClasses({ variant = 'primary', size = 'main', block = false, className }: DButtonStyle) {
  return cn(
    'drv-tap inline-flex select-none items-center justify-center gap-2 rounded-[10px] text-center',
    'd-body font-semibold',
    'disabled:pointer-events-none disabled:opacity-45 aria-disabled:pointer-events-none aria-disabled:opacity-45',
    '[&_svg]:size-6 [&_svg]:shrink-0',
    VARIANT[variant],
    variant === 'link' ? LINK_BOX : SIZE[size],
    block && 'w-full',
    className,
  );
}

export interface DButtonProps extends ComponentPropsWithRef<'button'>, Omit<DButtonStyle, 'className'> {
  icon?: ReactNode;
  iconRight?: ReactNode;
  /** Действие выполняется: кнопка заблокирована, вместо иконки — спиннер. */
  loading?: boolean;
}

export function DButton({
  variant,
  size,
  block,
  icon,
  iconRight,
  loading = false,
  disabled,
  className,
  children,
  type = 'button',
  ...rest
}: DButtonProps) {
  return (
    <button
      type={type}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      className={dButtonClasses({ variant, size, block, className })}
      {...rest}
    >
      {loading ? <Spinner size="md" /> : icon}
      {children}
      {iconRight}
    </button>
  );
}

/** Кнопка-иконка 48 × 48 с иконкой 24 px (шапка, закрыть). Подпись — в aria-label. */
export const ICON_BUTTON =
  'drv-tap relative inline-flex size-12 shrink-0 items-center justify-center rounded-full text-ink hover:bg-surface-2 active:bg-surface-3 [&_svg]:size-6';

export interface DButtonLinkProps extends LinkProps, Omit<DButtonStyle, 'className'> {
  icon?: ReactNode;
}

/** Переход внутри приложения, который выглядит как кнопка. */
export function DButtonLink({ variant, size, block, icon, className, children, ...rest }: DButtonLinkProps) {
  return (
    <Link className={dButtonClasses({ variant, size, block, className })} {...rest}>
      {icon}
      {children}
    </Link>
  );
}
