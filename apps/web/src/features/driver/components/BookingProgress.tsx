/**
 * Индикатор записи «Шаг 1 из 2 · Груз»: две тонкие полоски — груз, время. Видно, что осталось
 * совсем немного, и запись не кажется анкетой.
 */
import { useT, type TKey } from '@/lib/i18n';
import { cn } from '@/ui';

export type BookingStep = 1 | 2;

const STEP_NAMES: Readonly<Record<BookingStep, TKey>> = {
  1: 'driver.booking.steps.cargo',
  2: 'driver.booking.steps.window',
};

const TOTAL = 2;

export function BookingProgress({ step }: { step: BookingStep }) {
  const t = useT();
  return (
    <div className="flex flex-col gap-2">
      <div aria-hidden="true" className="flex gap-1">
        {Array.from({ length: TOTAL }, (_, index) => (
          <span key={index} className={cn('h-1 flex-1 rounded-full', index < step ? 'bg-primary' : 'bg-surface-3')} />
        ))}
      </div>
      <p className="d-caption font-medium text-ink-muted">
        {t('driver.booking.progress', { current: String(step), total: String(TOTAL) })} · {t(STEP_NAMES[step])}
      </p>
    </div>
  );
}
