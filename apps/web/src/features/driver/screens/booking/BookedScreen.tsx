/**
 * «Вы записаны» — сильное начало рейса (правило «пика и конца»): чистый «билет», как посадочный
 * в приложении авиакомпании. Номер машины, окно крупно, день, куда въезжать (КПП и полоса) и когда
 * выезжать. Ниже — «Пропуск» и «В календарь»; главная кнопка ведёт на карту рейса.
 * После первой записи — один раз — подсказка «Установить приложение».
 */
import { MINUTE, type VisitDTO } from '@tz/shared';
import { CalendarPlus, Check, Map as MapIcon, QrCode } from 'lucide-react';
import { Link, useParams } from 'react-router';
import { useBootstrap } from '@/lib/bootstrap';
import { useT } from '@/lib/i18n';
import { usePlantNow } from '@/lib/store';
import { useFormat } from '@/lib/useFormat';
import { PlateBadge } from '@/ui';
import { ScreenLayout } from '../../components/ScreenLayout';
import { useTrip } from '../../hooks/useTrips';
import { useLeaveAt } from '../../hooks/useVisitView';
import { dayLabel, dayOptionAt } from '../../lib/bookingDays';
import { buildCalendarFile, saveCalendarFile } from '../../lib/calendarFile';
import { haptic } from '../../lib/haptics';
import { driverPaths } from '../../routes';
import { InstallPrompt } from '../../shell/InstallPrompt';
import { DButtonLink, DSkeleton, FactList, FactRow } from '../../ui';

/** Действие внизу билета: половина ширины, текст цвета бренда. */
const TICKET_ACTION =
  'drv-tap flex min-h-12 items-center justify-center gap-2 px-3 font-semibold text-primary-ink hover:bg-surface-2 active:bg-surface-3';

function useAddToCalendar(visit: VisitDTO, slotStart: number, slotEnd: number, leaveAt: number | null) {
  const t = useT();
  const { gates, gateName, plantName } = useBootstrap();
  const firstGate = gates[0];
  return () => {
    haptic('tap');
    const content = buildCalendarFile({
      uid: `${visit.id}@tura-zhol`,
      start: slotStart,
      end: slotEnd,
      title: t('driver.booked.calendarTitle', { plant: plantName(), number: visit.number }),
      location: `${plantName()} · ${firstGate ? gateName(firstGate.id) : ''}`,
      description: t('driver.booked.calendarBody', { plate: visit.plate }),
      alarmMinutesBefore: leaveAt === null ? null : Math.max(5, Math.round((slotStart - leaveAt) / MINUTE)),
      now: Date.now(),
    });
    saveCalendarFile(`tura-zhol-${visit.number}.ics`, content);
  };
}

function Ticket({ visit, slotStart }: { visit: VisitDTO; slotStart: number }) {
  const t = useT();
  const f = useFormat();
  const { gates, gateName, settings, materialName, supplierName } = useBootstrap();
  const now = usePlantNow(60_000);
  const leaveAt = useLeaveAt(visit);
  const slotEnd = visit.slotEnd ?? slotStart + settings.slotMinutes * MINUTE;
  const firstGate = gates[0];
  const dayOption = dayOptionAt(slotStart, now, settings.utcOffsetMin);
  const addToCalendar = useAddToCalendar(visit, slotStart, slotEnd, leaveAt);
  // «08:20» и ниже «через 35 мин» сегодня, «завтра, 08:20» — в другой день.
  const sameDay = (at: number) => f.dayLabel(at, now) === f.dayLabel(now, now);

  return (
    <>
      <section className="flex flex-col items-center gap-2 pt-2 text-center">
        <span aria-hidden="true" className="drv-pop grid size-16 place-items-center rounded-full bg-success text-white">
          <Check className="size-9" strokeWidth={3} />
        </span>
        {/* Для диктора заголовок экрана — h1 каркаса; здесь — то же крупно для глаз. */}
        <p aria-hidden="true" className="d-status">
          {t('driver.booked.title')}
        </p>
        <p className="text-ink-muted">{t('driver.facts.trip', { number: visit.number })}</p>
      </section>

      <article
        aria-label={t('driver.booked.ticket')}
        className="drv-enter-rise overflow-hidden rounded-2xl border border-line bg-surface shadow-[var(--d-shadow-card)]"
      >
        <div className="flex flex-col gap-3 px-5 pb-5 pt-4">
          <div className="flex items-center justify-between gap-3">
            <PlateBadge plate={visit.plate} size="md" />
            <span className="d-caption truncate text-right text-ink-muted">{materialName(visit.materialId)}</span>
          </div>
          <div>
            <p className="d-caption font-semibold text-ink-muted">{t('driver.booked.window')}</p>
            <p className="d-num text-[2.5rem] font-bold leading-[2.75rem] tracking-[-0.025em]">{f.window(slotStart, slotEnd)}</p>
            <p className="font-medium">{dayLabel(dayOption, t, settings.utcOffsetMin)}</p>
          </div>
        </div>
        <div className="drv-ticket-cut mx-5 border-t-2 border-dashed border-line" />
        <div className="px-5 pb-4 pt-4">
          <FactList>
            {leaveAt !== null && (
              <FactRow
                label={t('driver.booked.leaveAt')}
                hint={sameDay(leaveAt) && leaveAt > now ? f.relative(leaveAt, now) : undefined}
              >
                {sameDay(leaveAt) ? f.time(leaveAt) : f.dateTime(leaveAt, now)}
              </FactRow>
            )}
            <FactRow label={t('driver.booked.gate')} hint={t('driver.common.lane')} numeric={false}>
              {firstGate ? gateName(firstGate.id) : t('driver.common.lane')}
            </FactRow>
            {visit.supplierId && (
              <FactRow label={t('driver.booked.from')} numeric={false}>
                <span className="block max-w-[11rem] truncate">{supplierName(visit.supplierId)}</span>
              </FactRow>
            )}
          </FactList>
        </div>
        <div className="grid grid-cols-2 divide-x divide-line border-t border-line">
          <Link to={driverPaths.pass} className={TICKET_ACTION}>
            <QrCode aria-hidden="true" className="size-5" />
            {t('driver.booked.pass')}
          </Link>
          <button type="button" onClick={addToCalendar} className={TICKET_ACTION}>
            <CalendarPlus aria-hidden="true" className="size-5" />
            {t('driver.booked.calendar')}
          </button>
        </div>
      </article>
    </>
  );
}

export function BookedScreen() {
  const t = useT();
  const { visitId } = useParams();
  const { visit } = useTrip(visitId);
  return (
    <ScreenLayout
      kind="sub"
      title={t('driver.booked.title')}
      titleHidden={visit?.slotStart != null}
      backTo={driverPaths.home}
      footer={
        <DButtonLink to={driverPaths.home} replace block icon={<MapIcon />}>
          {t('driver.booked.toTrip')}
        </DButtonLink>
      }
    >
      {visit && visit.slotStart !== null ? (
        <>
          <Ticket visit={visit} slotStart={visit.slotStart} />
          <InstallPrompt />
        </>
      ) : (
        <DSkeleton className="h-80 rounded-2xl" />
      )}
    </ScreenLayout>
  );
}
