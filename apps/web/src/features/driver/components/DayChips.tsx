/**
 * Выбор дня — горизонтальные чипы «Сегодня · 25 ноября», «Завтра · 26 ноября», «Пт · 27 ноября»,
 * как в приложениях записи. Одно касание; выбранный — заливкой бренда.
 */
import { useBootstrap } from '@/lib/bootstrap';
import { useT } from '@/lib/i18n';
import { cn } from '@/ui';
import { dayChipDate, dayChipTitle, type BookingDayOption } from '../lib/bookingDays';
import { haptic } from '../lib/haptics';

export interface DayChipsProps {
  options: readonly BookingDayOption[];
  value: string;
  onChange: (key: string) => void;
}

export function DayChips({ options, value, onChange }: DayChipsProps) {
  const t = useT();
  const { settings } = useBootstrap();
  return (
    <div
      role="radiogroup"
      aria-label={t('driver.booking.dayLabel')}
      className="-mx-4 flex snap-x scroll-px-4 gap-2 overflow-x-auto px-4 pb-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
    >
      {options.map((option) => {
        const checked = option.key === value;
        const title = dayChipTitle(option, t, settings.utcOffsetMin);
        const date = dayChipDate(option.at, t, settings.utcOffsetMin);
        return (
          <button
            key={option.key}
            type="button"
            role="radio"
            aria-checked={checked}
            // Имя для диктора — видимый текст чипа: «Завтра, 26 ноября».
            aria-label={`${title}, ${date}`}
            onClick={() => {
              if (!checked) haptic('tap');
              onChange(option.key);
            }}
            className={cn(
              'drv-tap flex min-h-14 min-w-[6.25rem] flex-1 shrink-0 snap-start flex-col items-start justify-center rounded-2xl border px-3.5 py-2 text-left',
              checked
                ? 'border-primary bg-primary text-[color:var(--d-on-primary)]'
                : 'border-line-strong bg-surface text-ink hover:bg-surface-2',
            )}
          >
            <span className="font-semibold leading-6">{title}</span>
            <span className={cn('d-caption', checked ? 'opacity-90' : 'text-ink-muted')}>{date}</span>
          </button>
        );
      })}
    </div>
  );
}
