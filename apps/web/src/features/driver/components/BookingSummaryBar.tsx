/**
 * Низ экрана записи: сводка выбранного двумя строками («Сегодня · выезд в 08:15» / «09:00–09:30»)
 * и кнопка «Записаться» справа — как «Заказать» в приложении такси.
 */
import type { SlotDTO } from '@tz/shared';
import type { ReactNode } from 'react';
import { useT } from '@/lib/i18n';
import { useFormat } from '@/lib/useFormat';
import { dayChipTitle, type BookingDayOption } from '../lib/bookingDays';
import { DButton } from '../ui';

export interface BookingSummaryBarProps {
  day: BookingDayOption;
  slot: SlotDTO | null;
  utcOffsetMin: number;
  label: string;
  icon: ReactNode;
  loading: boolean;
  onSubmit: () => void;
}

export function BookingSummaryBar({ day, slot, utcOffsetMin, label, icon, loading, onSubmit }: BookingSummaryBarProps) {
  const t = useT();
  const f = useFormat();
  const leave = slot?.leaveAt == null ? null : t('driver.booking.leaveAt', { time: f.time(slot.leaveAt) });
  return (
    <div className="flex items-center gap-3">
      <div aria-live="polite" className="min-w-0 flex-1">
        {/* Сверху мелко — день и когда выезжать, ниже крупно — окно: обе строки помещаются и на 360 px. */}
        <p className="d-caption truncate text-ink-muted">
          {[dayChipTitle(day, t, utcOffsetMin), slot ? leave : null].filter(Boolean).join(' · ')}
        </p>
        {slot ? (
          <p className="d-num truncate text-lg font-bold leading-6">{f.window(slot.start, slot.end)}</p>
        ) : (
          <p className="truncate font-medium text-ink-muted">{t('driver.booking.pickSlot')}</p>
        )}
      </div>
      {/* Значок кнопки — только на широком экране: на 360 px место нужно сводке слева. */}
      <DButton
        icon={<span className="hidden min-[400px]:contents">{icon}</span>}
        disabled={slot === null}
        loading={loading}
        onClick={onSubmit}
        className="shrink-0 px-5"
      >
        {label}
      </DButton>
    </div>
  );
}
