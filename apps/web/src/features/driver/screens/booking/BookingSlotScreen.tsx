/**
 * Запись, шаг 2 — «Когда поедете?»: чипы дня и окна этого дня. Первое окно, которое советует ИИ,
 * уже выбрано: внизу закреплена сводка («Сегодня, 25 ноября · 09:00–09:30 · выезд в 08:15»)
 * и одна кнопка «Записаться». Ошибки записи объясняем на месте и сразу предлагаем выход.
 */
import { CalendarCheck } from 'lucide-react';
import { useState } from 'react';
import { Navigate, useNavigate, useSearchParams } from 'react-router';
import { isApiError } from '@/lib/api';
import { useBootstrap } from '@/lib/bootstrap';
import { useErrorMessage } from '@/lib/errors';
import { useT } from '@/lib/i18n';
import { toast } from '@/ui';
import { BookingProgress } from '../../components/BookingProgress';
import { BookingSummaryBar } from '../../components/BookingSummaryBar';
import { CargoSummary } from '../../components/CargoSummary';
import { ScreenLayout } from '../../components/ScreenLayout';
import { SlotPicker } from '../../components/SlotPicker';
import { useBook } from '../../hooks/useBooking';
import { useSlotChoice } from '../../hooks/useSlotChoice';
import { useBookingDays } from '../../hooks/useBookingDays';
import { haptic } from '../../lib/haptics';
import { driverPaths, readCargo, type CargoChoice } from '../../routes';
import { departuresActions } from '../../storage/departures';
import { prefsActions } from '../../storage/prefs';
import { DButtonLink } from '../../ui';

function SlotStep({ cargo, dayParam }: { cargo: CargoChoice; dayParam: string | null }) {
  const t = useT();
  const navigate = useNavigate();
  const { settings } = useBootstrap();
  const [, setParams] = useSearchParams();
  const describeError = useErrorMessage();
  const [chosen, setChosen] = useState<number | null>(null);
  const [alreadyBooked, setAlreadyBooked] = useState(false);
  const book = useBook();
  const { days, day } = useBookingDays(dayParam);
  const choice = useSlotChoice({
    materialId: cargo.materialId,
    supplierId: cargo.supplierId,
    date: day.key,
    chosen,
    currentStart: null,
  });
  const selected = choice.selected;

  const changeDay = (key: string) => {
    setChosen(null);
    setParams(
      (current) => {
        current.set('day', key);
        return current;
      },
      { replace: true },
    );
  };

  const submit = () => {
    if (selected === null) return;
    book.mutate(
      {
        plate: cargo.plate,
        materialId: cargo.materialId,
        supplierId: cargo.supplierId,
        waybillId: cargo.waybillId,
        slotStart: selected.start,
      },
      {
        onSuccess: (visit) => {
          haptic('success');
          prefsActions.rememberPlate(cargo.plate);
          // Билет и карта рейса покажут то же «выезд в …», что было на карточке окна.
          if (selected.leaveAt !== null && visit.slotStart !== null) {
            departuresActions.remember(visit.id, visit.slotStart, selected.leaveAt);
          }
          navigate(driverPaths.booked(visit.id), { replace: true });
        },
        onError: (error) => {
          haptic('error');
          if (isApiError(error) && error.code === 'slot_full') {
            toast.warning(t('driver.booking.slotFull'));
            setChosen(null);
            void choice.query.refetch();
          } else if (isApiError(error) && error.code === 'conflict') {
            setAlreadyBooked(true);
          } else {
            toast.error(describeError(error));
          }
        },
      },
    );
  };

  const footer = alreadyBooked ? (
    <>
      <p className="d-caption text-center font-medium text-warning-ink">{t('driver.booking.alreadyBooked')}</p>
      <DButtonLink to={driverPaths.home} block>
        {t('driver.booking.openTrip')}
      </DButtonLink>
    </>
  ) : (
    <BookingSummaryBar
      day={day}
      slot={selected}
      utcOffsetMin={settings.utcOffsetMin}
      label={t('driver.booking.submitShort')}
      icon={<CalendarCheck />}
      loading={book.isPending}
      onSubmit={submit}
    />
  );

  return (
    <ScreenLayout
      kind="sub"
      largeTitle
      title={t('driver.booking.stepSlot')}
      backTo={driverPaths.book(cargo.plate)}
      above={<BookingProgress step={2} />}
      footer={footer}
    >
      <CargoSummary cargo={cargo} changeTo={driverPaths.book(cargo.plate)} />
      <SlotPicker choice={choice} days={days} day={day} onDayChange={changeDay} onChoose={setChosen} />
    </ScreenLayout>
  );
}

export function BookingSlotScreen() {
  const [params] = useSearchParams();
  const cargo = readCargo(params);
  if (cargo === null) return <Navigate to={driverPaths.book()} replace />;
  return <SlotStep cargo={cargo} dayParam={params.get('day')} />;
}
