/**
 * Факты «как в квитанции»: подпись слева серым, значение справа, строки через тонкий разделитель.
 * Числа — с цифрами одинаковой ширины, чтобы время и вес в столбце стояли ровно.
 */
import type { ReactNode } from 'react';
import { cn } from '@/ui';
import { tidyNode } from '../lib/typography';

export function FactList({ children, className }: { children: ReactNode; className?: string }) {
  return <dl className={cn('flex flex-col divide-y divide-line', className)}>{children}</dl>;
}

export type FactTone = 'default' | 'attention' | 'muted';

const HINT_TONE: Readonly<Record<FactTone, string>> = {
  default: 'text-ink-muted',
  muted: 'text-ink-muted',
  attention: 'text-warning-ink font-semibold',
};

export interface FactRowProps {
  label: ReactNode;
  children: ReactNode;
  /** Пояснение под значением: «успеваете к окну», «допуск ± 225 кг». */
  hint?: ReactNode;
  hintTone?: FactTone;
  /** Итоговая строка (нетто): значение крупнее. */
  strong?: boolean;
  /**
   * Значение — число или время (по умолчанию): цифры одинаковой ширины. Для текста (груз, номер
   * накладной) — false: табличные цифры Inter раздвигают дефис («ТЖ - 1543»).
   */
  numeric?: boolean;
}

export function FactRow({ label, children, hint, hintTone = 'default', strong = false, numeric = true }: FactRowProps) {
  return (
    <div className="flex items-center justify-between gap-4 py-3 first:pt-0 last:pb-0">
      <dt className="min-w-0 text-ink-muted">{label}</dt>
      <dd className="flex min-w-0 flex-col items-end text-right">
        <span className={cn('text-ink', numeric && 'd-num', strong ? 'text-xl leading-7 font-bold' : 'font-semibold')}>
          {children}
        </span>
        {hint && <span className={cn('d-caption', HINT_TONE[hintTone])}>{tidyNode(hint)}</span>}
      </dd>
    </div>
  );
}
