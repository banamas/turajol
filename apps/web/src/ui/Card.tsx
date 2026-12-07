import type { ElementType, HTMLAttributes, ReactNode } from 'react';
import { cn } from './cn';

export type CardPadding = 'none' | 'sm' | 'md' | 'lg';

const PADDING: Readonly<Record<CardPadding, string>> = {
  none: '',
  sm: 'p-3',
  md: 'p-4 sm:p-5',
  lg: 'p-5 sm:p-7',
};

export interface CardProps extends HTMLAttributes<HTMLElement> {
  padding?: CardPadding;
  /** Семантика: section для смыслового блока, article — для самостоятельной карточки (визит, тревога). */
  as?: 'div' | 'section' | 'article' | 'li';
  /** Карточка кликабельна целиком — подсветка при наведении. */
  interactive?: boolean;
}

export function Card({ padding = 'md', as = 'div', interactive = false, className, ...rest }: CardProps) {
  const Component: ElementType = as;
  return (
    <Component
      className={cn(
        'rounded-2xl border border-line bg-surface text-ink shadow-card',
        interactive && 'transition-[box-shadow,border-color] duration-150 hover:border-line-strong hover:shadow-raised',
        PADDING[padding],
        className,
      )}
      {...rest}
    />
  );
}

export interface CardHeaderProps {
  title: ReactNode;
  subtitle?: ReactNode;
  /** Кнопки справа от заголовка. */
  actions?: ReactNode;
  icon?: ReactNode;
  /** Уровень заголовка в документе (по умолчанию h2). */
  headingLevel?: 2 | 3 | 4;
  className?: string;
}

export function CardHeader({ title, subtitle, actions, icon, headingLevel = 2, className }: CardHeaderProps) {
  const Heading: ElementType = `h${headingLevel}`;
  return (
    <div className={cn('mb-4 flex items-start gap-3', className)}>
      {icon && <span className="mt-0.5 text-ink-muted [&_svg]:size-5">{icon}</span>}
      <div className="min-w-0 flex-1">
        <Heading className="text-base font-bold leading-snug text-ink">{title}</Heading>
        {subtitle && <p className="mt-0.5 text-sm text-ink-muted">{subtitle}</p>}
      </div>
      {actions && <div className="flex shrink-0 items-center gap-2">{actions}</div>}
    </div>
  );
}
