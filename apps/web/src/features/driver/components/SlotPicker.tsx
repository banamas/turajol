/**
 * Выбор окна: чипы дней сверху, затем до двух карточек «ИИ советует» и сетка остальных окон дня.
 * Данные — из useSlotChoice. Пока окна грузятся — скелет, нет окон — понятный выход («Завтра»).
 */
import { CalendarX } from 'lucide-react';
import type { ReactNode } from 'react';
import { useT } from '@/lib/i18n';
import type { SlotChoice } from '../hooks/useSlotChoice';
import type { BookingDayOption } from '../lib/bookingDays';
import { DButton, DSkeleton, Empty, SectionTitle } from '../ui';
import { AllSlots } from './AllSlots';
import { DayChips } from './DayChips';
import { SlotCard } from './SlotCard';

export interface SlotPickerProps {
  choice: SlotChoice;
  days: readonly BookingDayOption[];
  day: BookingDayOption;
  onDayChange: (key: string) => void;
  onChoose: (start: number) => void;
  currentStart?: number | null;
}

function SlotsSkeleton() {
  return (
    <div aria-hidden="true" className="flex flex-col gap-3">
      <DSkeleton className="h-28 rounded-2xl" />
      <DSkeleton className="h-28 rounded-2xl" />
      <div className="grid grid-cols-3 gap-2">
        {Array.from({ length: 6 }, (_, index) => (
          <DSkeleton key={index} className="h-[4.25rem] rounded-xl" />
        ))}
      </div>
    </div>
  );
}

export function SlotPicker({ choice, days, day, onDayChange, onChoose, currentStart = null }: SlotPickerProps) {
  const t = useT();
  const { query, slots, recommended, selected, hasChoice, earliestStart } = choice;
  const next = days[day.offset + 1];

  let body: ReactNode;
  if (query.isPending) body = <SlotsSkeleton />;
  else if (!hasChoice) {
    body = (
      <Empty
        icon={CalendarX}
        title={t('driver.booking.noSlots')}
        action={
          next ? (
            <DButton variant="secondary" size="regular" onClick={() => onDayChange(next.key)}>
              {t('driver.booking.noSlotsNext')}
            </DButton>
          ) : undefined
        }
      />
    );
  } else {
    body = (
      <>
        {recommended.length > 0 && (
          <section>
            <SectionTitle>{t('driver.booking.recommended')}</SectionTitle>
            <div role="radiogroup" aria-label={t('driver.booking.recommended')} className="flex flex-col gap-2">
              {recommended.map((slot) => (
                <SlotCard
                  key={slot.start}
                  slot={slot}
                  earliest={slot.start === earliestStart}
                  selected={selected?.start === slot.start}
                  onSelect={() => onChoose(slot.start)}
                />
              ))}
            </div>
          </section>
        )}
        <AllSlots
          slots={slots}
          selected={selected?.start ?? null}
          onSelect={onChoose}
          currentStart={currentStart}
          exclude={new Set(recommended.map((slot) => slot.start))}
        />
      </>
    );
  }

  return (
    <>
      <DayChips options={days} value={day.key} onChange={onDayChange} />
      {body}
    </>
  );
}
