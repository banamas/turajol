/**
 * Списки «как в настройках телефона»: строки в одной белой группе через тонкие разделители.
 * Строка — иконка 24 px слева, заголовок 17 и подпись 14, справа значение или стрелка.
 * Высота не меньше 56 px — попадают и в перчатках.
 */
import { Check, ChevronRight, type LucideIcon } from 'lucide-react';
import type { ComponentPropsWithRef, ReactNode } from 'react';
import { Link, type LinkProps } from 'react-router';
import { cn } from '@/ui';
import { tidyNode } from '../lib/typography';

export interface ListGroupProps {
  children: ReactNode;
  className?: string;
  /** Подпись группы для диктора (role="radiogroup" и т. п. задаёт сам список). */
  label?: string;
  role?: 'list' | 'radiogroup';
}

export function ListGroup({ children, className, label, role }: ListGroupProps) {
  const classes = cn(
    'flex flex-col divide-y divide-line overflow-hidden rounded-xl border border-line bg-surface shadow-[var(--d-shadow-card)]',
    className,
  );
  // Радиогруппа — не список: роль radiogroup на <ul> ломает его семантику, поэтому <div>.
  if (role === 'radiogroup') {
    return (
      <div role="radiogroup" aria-label={label} className={classes}>
        {children}
      </div>
    );
  }
  return (
    <ul aria-label={label} className={classes}>
      {children}
    </ul>
  );
}

export type RowTone = 'default' | 'brand' | 'danger';

const TITLE_TONE: Readonly<Record<RowTone, string>> = {
  default: 'text-ink',
  brand: 'text-primary-ink',
  danger: 'text-danger-ink',
};

const ICON_TONE: Readonly<Record<RowTone, string>> = {
  default: 'text-ink-muted',
  brand: 'text-primary-ink',
  danger: 'text-danger-ink',
};

export interface RowContentProps {
  icon?: LucideIcon;
  /** Вместо иконки — свой элемент слева (цветная метка груза, точка «новое»). */
  leading?: ReactNode;
  title: ReactNode;
  subtitle?: ReactNode;
  /** Справа: значение, время, отметка выбора. */
  trailing?: ReactNode;
  chevron?: boolean;
  tone?: RowTone;
}

const ROW = 'flex min-h-14 w-full gap-3 px-4 py-3 text-left';
const CENTER = 'items-center';
const INTERACTIVE = 'transition-colors hover:bg-surface-2 active:bg-surface-3 disabled:opacity-50';

function RowContent({ icon: Icon, leading, title, subtitle, trailing, chevron, tone = 'default' }: RowContentProps) {
  return (
    <>
      {Icon ? (
        <Icon aria-hidden="true" className={cn('size-6 shrink-0', ICON_TONE[tone])} />
      ) : (
        leading
      )}
      <span className="flex min-w-0 flex-1 flex-col">
        <span className={cn('d-body font-medium', TITLE_TONE[tone])}>{tidyNode(title)}</span>
        {subtitle && <span className="d-caption text-ink-muted">{tidyNode(subtitle)}</span>}
      </span>
      {trailing}
      {chevron && <ChevronRight aria-hidden="true" className="size-6 shrink-0 text-ink-subtle" />}
    </>
  );
}

export type ListButtonProps = RowContentProps & Omit<ComponentPropsWithRef<'button'>, 'title' | 'children'>;

export function ListButton({
  icon,
  leading,
  title,
  subtitle,
  trailing,
  chevron,
  tone,
  className,
  type = 'button',
  role,
  ...rest
}: ListButtonProps) {
  const button = (
    <button type={type} role={role} className={cn(ROW, CENTER, INTERACTIVE, className)} {...rest}>
      <RowContent {...{ icon, leading, title, subtitle, trailing, chevron, tone }} />
    </button>
  );
  // Вариант радиогруппы — без <li>: группа тогда <div>.
  return role === 'radio' ? button : <li>{button}</li>;
}

export type ListLinkProps = RowContentProps & Omit<LinkProps, 'title' | 'children'>;

export function ListLink({ icon, leading, title, subtitle, trailing, chevron = true, tone, className, ...rest }: ListLinkProps) {
  return (
    <li>
      <Link className={cn(ROW, CENTER, INTERACTIVE, className)} {...rest}>
        <RowContent {...{ icon, leading, title, subtitle, trailing, chevron, tone }} />
      </Link>
    </li>
  );
}

export type ListAnchorProps = RowContentProps & Omit<ComponentPropsWithRef<'a'>, 'title' | 'children'>;

/** Внешняя ссылка (tel:) — работает и без интернета. */
export function ListAnchor({ icon, leading, title, subtitle, trailing, chevron, tone, className, ...rest }: ListAnchorProps) {
  return (
    <li>
      <a className={cn(ROW, CENTER, INTERACTIVE, className)} {...rest}>
        <RowContent {...{ icon, leading, title, subtitle, trailing, chevron, tone }} />
      </a>
    </li>
  );
}

export interface ListAside extends Omit<ComponentPropsWithRef<'a'>, 'children'> {
  /** Короткая подпись справа («Яндекс»); полное название для диктора — в aria-label. */
  label: ReactNode;
}

export type ListSplitAnchorProps = ListAnchorProps & { aside: ListAside };

/**
 * Внешняя ссылка строкой и справа вторая — запасной вариант того же действия
 * («Маршрут до КПП» в 2ГИС | «Яндекс»). Две отдельные цели касания через разделитель, не вложенные.
 */
export function ListSplitAnchor({
  aside: { label, className: asideClassName, ...asideRest },
  icon,
  leading,
  title,
  subtitle,
  trailing,
  chevron,
  tone,
  className,
  ...rest
}: ListSplitAnchorProps) {
  return (
    <li className="flex items-stretch">
      <a className={cn(ROW, CENTER, INTERACTIVE, 'min-w-0 flex-1', className)} {...rest}>
        <RowContent {...{ icon, leading, title, subtitle, trailing, chevron, tone }} />
      </a>
      <a
        className={cn(
          'd-caption flex min-w-18 shrink-0 items-center justify-center border-l border-line px-3 font-semibold text-primary-ink',
          INTERACTIVE,
          asideClassName,
        )}
        {...asideRest}
      >
        {label}
      </a>
    </li>
  );
}

export interface ListItemProps extends RowContentProps {
  /** start — для многострочного текста: иконка у первой строки, а не посередине. */
  align?: 'center' | 'start';
}

/** Строка без действия: сведения, пункт пояснения. */
export function ListItem({ align = 'center', ...content }: ListItemProps) {
  return (
    <li className={cn(ROW, align === 'start' ? 'items-start [&>svg]:mt-px' : CENTER)}>
      <RowContent {...content} />
    </li>
  );
}

/** Отметка выбора в радиострочке: кружок с точкой. */
export function RadioMark({ checked }: { checked: boolean }) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        'grid size-6 shrink-0 place-items-center rounded-full border-2 transition-colors',
        checked ? 'border-primary' : 'border-line-strong',
      )}
    >
      {checked && <span className="size-3 rounded-full bg-primary" />}
    </span>
  );
}

/** Отметка выбранного варианта без кружка — для коротких списков (язык, тема). */
export function CheckMark({ checked }: { checked: boolean }) {
  return checked ? (
    <Check aria-hidden="true" className="size-6 shrink-0 text-primary-ink" />
  ) : (
    <span aria-hidden="true" className="size-6 shrink-0" />
  );
}
