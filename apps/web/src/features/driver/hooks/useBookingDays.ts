/** Дни записи чипами и выбранный день (из адреса) — по часам завода. */
import { useBootstrap } from '@/lib/bootstrap';
import { usePlantNow } from '@/lib/store';
import { bookingDayOptions, resolveBookingDay, type BookingDayOption } from '../lib/bookingDays';

export interface BookingDays {
  days: BookingDayOption[];
  day: BookingDayOption;
}

export function useBookingDays(dayParam: string | null): BookingDays {
  const { settings } = useBootstrap();
  const now = usePlantNow(60_000);
  return {
    days: bookingDayOptions(now, settings.utcOffsetMin),
    day: resolveBookingDay(dayParam, now, settings.utcOffsetMin),
  };
}
