/**
 * «Выбрать другое окно» — водитель сам меняет окно, предложенное системой. Контроль над своим временем
 * снимает неприятие алгоритма: люди спокойнее принимают ИИ, если могут поправить его решение.
 * Тот же экран, что и запись: чипы дня, окна, сводка и кнопка внизу.
 */
import { localDateKey, type VisitDTO } from '@tz/shared';
import { CalendarCheck } from 'lucide-react';
import { useState } from 'react';
import { Navigate, useNavigate, useSearchParams } from 'react-router';
import { useBootstrap } from '@/lib/bootstrap';
import { useErrorMessage } from '@/lib/errors';
import { useT } from '@/lib/i18n';
import { useFormat } from '@/lib/useFormat';
import { toast } from '@/ui';
import { BookingSummaryBar } from '../../components/BookingSummaryBar';
import { ScreenLayout } from '../../components/ScreenLayout';
import { SlotPicker } from '../../components/SlotPicker';
import { useReschedule } from '../../hooks/useBooking';
import { useBookingDays } from '../../hooks/useBookingDays';
import { useCurrentVisit } from '../../hooks/useCurrentVisit';
import { useSlotChoice } from '../../hooks/useSlotChoice';
import { haptic } from '../../lib/haptics';
import { driverPaths } from '../../routes';
import { departuresActions } from '../../storage/departures';
import { DSkeleton } from '../../ui';

function RescheduleStep({ visit, dayParam }: { visit: VisitDTO; dayParam: string | null }) {
  const t = useT();
  const f = useFormat();
  const navigate = useNavigate();
  const { settings } = useBootstrap();
  const [, setParams] = useSearchParams();
  const describeError = useErrorMessage();
  const [chosen, setChosen] = useState<number | null>(null);
  const { days, day } = useBookingDays(dayParam);
  const choice = useSlotChoice({
    materialId: visit.materialId,
    supplierId: visit.supplierId,
    date: day.key,
    chosen,
    currentStart: visit.slotStart,
  });
  const reschedule = useReschedule();
  const selected = choice.selected;

  const submit = () => {
    if (selected === null) return;
    reschedule.mutate(
      { visitId: visit.id, slotStart: selected.start },
      {
        onSuccess: () => {
          haptic('success');
          // Карта рейса покажет то же «выезд в …», что было на карточке нового окна.
          if (selected.leaveAt !== null) departuresActions.remember(visit.id, selected.start, selected.leaveAt);
          toast.success(t('driver.booking.rescheduled', { window: f.window(selected.start, selected.end) }));
          navigate(driverPaths.home, { replace: true });
        },
        onError: (error) => {
          haptic('error');
          toast.error(describeError(error));
          setChosen(null);
          void choice.query.refetch();
        },
      },
    );
  };

  return (
    <ScreenLayout
      kind="sub"
      largeTitle
      title={t('driver.booking.rescheduleTitle')}
      footer={
        <BookingSummaryBar
          day={day}
          slot={selected}
          utcOffsetMin={settings.utcOffsetMin}
          label={t('driver.booking.rescheduleShort')}
          icon={<CalendarCheck />}
          loading={reschedule.isPending}
          onSubmit={submit}
        />
      }
    >
      <SlotPicker
        choice={choice}
        days={days}
        day={day}
        onDayChange={(next) => {
          setChosen(null);
          setParams({ day: next }, { replace: true });
        }}
        onChoose={setChosen}
        currentStart={visit.slotStart}
      />
    </ScreenLayout>
  );
}

export function RescheduleScreen() {
  const [params] = useSearchParams();
  const { settings } = useBootstrap();
  const current = useCurrentVisit();
  const visit = current.data?.visit ?? null;
  if (current.data === undefined) return <DSkeleton className="m-4 h-64 rounded-2xl" />;
  if (visit === null) return <Navigate to={driverPaths.home} replace />;
  // По умолчанию — день текущего окна: переносят чаще всего в пределах того же дня.
  const visitDay = visit.slotStart === null ? null : localDateKey(visit.slotStart, settings.utcOffsetMin);
  return <RescheduleStep visit={visit} dayParam={params.get('day') ?? visitDay} />;
}
