/**
 * Карточка водителя: белая, рамка 1 px, скругление 12 px, едва заметная тень. Один уровень —
 * карточку в карточку не кладём: внутри только строки с разделителями.
 */
import type { HTMLAttributes, ReactNode } from 'react';
import { cn } from '@/ui';

export interface PanelProps extends HTMLAttributes<HTMLElement> {
  as?: 'div' | 'section' | 'article';
  /** none — содержимое само задаёт отступы (список строк, схема во всю ширину). */
  padding?: 'md' | 'none';
}

export function Panel({ as: Tag = 'div', padding = 'md', className, ...rest }: PanelProps) {
  return (
    <Tag
      className={cn(
        'rounded-xl border border-line bg-surface text-ink shadow-[var(--d-shadow-card)]',
        padding === 'md' && 'p-4',
        className,
      )}
      {...rest}
    />
  );
}

export interface PanelHeadingProps {
  title: ReactNode;
  /** Строка под заголовком: где и когда (весы, время). */
  meta?: ReactNode;
  /** Действие справа (ссылка «Изменить»). */
  action?: ReactNode;
  /** Отступ под заголовком; false — когда родитель сам задаёт промежутки (flex gap). */
  spaced?: boolean;
  className?: string;
}

/** Заголовок блока внутри карточки: 17 semibold, подпись — серым. */
export function PanelHeading({ title, meta, action, spaced = true, className }: PanelHeadingProps) {
  return (
    <div className={cn('flex items-start gap-3', spaced && 'mb-3', className)}>
      <div className="min-w-0 flex-1">
        <h2 className="d-heading">{title}</h2>
        {meta && <p className="d-caption d-num mt-0.5 text-ink-muted">{meta}</p>}
      </div>
      {action}
    </div>
  );
}

/** Подзаголовок раздела над списком (как в настройках телефона). */
export function SectionTitle({ children, className }: { children: ReactNode; className?: string }) {
  return <h2 className={cn('d-caption mb-2 px-1 font-semibold text-ink-muted', className)}>{children}</h2>;
}
