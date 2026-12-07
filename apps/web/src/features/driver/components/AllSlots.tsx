/**
 * «Другие окна» дня — сеткой времени, как запись к врачу или в барбершоп: время крупно и тонкая
 * полоска загрузки под ним. Недоступные окна — серые, с причиной одним словом («Мест нет», «Прошло»,
 * «Не успеете»). Рекомендованные ИИ окна — выше, карточками; здесь — все по времени.
 */
import type { SlotDTO, SlotHint } from '@tz/shared';
import { useT } from '@/lib/i18n';
import { useFormat } from '@/lib/useFormat';
import { cn } from '@/ui';
import { haptic } from '../lib/haptics';
import { placesLeft } from '../model/slots';
import { SectionTitle } from '../ui';
import { LoadLine } from './SlotCard';

/** Почему окно недоступно — в порядке важности для водителя. */
const BLOCKING_HINTS: readonly SlotHint[] = ['past', 'full', 'too_early_for_eta'];

function blockingHint(slot: SlotDTO): SlotHint | null {
  return BLOCKING_HINTS.find((hint) => slot.hints.includes(hint)) ?? (slot.available ? null : 'full');
}

export interface AllSlotsProps {
  slots: readonly SlotDTO[];
  selected: number | null;
  onSelect: (start: number) => void;
  /** Окно, которое уже за водителем (при переносе), — его не предлагаем. */
  currentStart?: number | null;
  /** Окна, уже показанные карточками выше, — здесь их не повторяем. */
  exclude?: ReadonlySet<number>;
}

export function AllSlots({ slots, selected, onSelect, currentStart = null, exclude }: AllSlotsProps) {
  const t = useT();
  const f = useFormat();
  // Прошедшие окна в начале дня — шум: показываем с первого ещё не закончившегося.
  const shown = [...slots]
    .filter((slot) => !slot.hints.includes('past') && !exclude?.has(slot.start))
    .sort((a, b) => a.start - b.start);
  if (shown.length === 0) return null;

  return (
    <section>
      <SectionTitle>{t('driver.booking.otherSlots')}</SectionTitle>
      <div role="radiogroup" aria-label={t('driver.booking.otherSlots')} className="grid grid-cols-3 gap-2 min-[400px]:grid-cols-4">
        {shown.map((slot) => {
          const blocked = blockingHint(slot);
          const own = slot.start === currentStart;
          const disabled = blocked !== null || own;
          const checked = !disabled && selected === slot.start;
          const note = own
            ? t('driver.booking.yourSlot')
            : blocked !== null
              ? t(`driver.booking.hintShort.${blocked}`)
              : t('driver.booking.placesShort', { count: placesLeft(slot) });
          return (
            <button
              key={slot.start}
              type="button"
              role="radio"
              aria-checked={checked}
              aria-label={`${f.window(slot.start, slot.end)}, ${note}`}
              disabled={disabled}
              onClick={() => {
                if (!checked) haptic('tap');
                onSelect(slot.start);
              }}
              className={cn(
                'drv-tap flex min-h-[4.25rem] flex-col items-stretch justify-center gap-1.5 rounded-xl border-2 px-2.5 py-2 text-left',
                checked
                  ? 'border-primary bg-primary-soft'
                  : disabled
                    ? 'border-transparent bg-surface-2 text-ink-subtle'
                    : 'border-line bg-surface hover:border-line-strong',
              )}
            >
              <span className={cn('d-num text-lg font-semibold leading-6', disabled && 'line-through decoration-1')}>
                {f.time(slot.start)}
              </span>
              {disabled ? (
                <span className="truncate text-xs font-medium leading-4">{note}</span>
              ) : (
                <LoadLine load={slot.load} />
              )}
            </button>
          );
        })}
      </div>
    </section>
  );
}
