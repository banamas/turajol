/**
 * Рейс над картой: плашка статуса сверху и шторка этапа снизу.
 *   свёрнута — строка статуса («Встаньте на место 14») и главная кнопка;
 *   половина — пояснение, причина изменения, частые действия кружками, 2–3 факта;
 *   развёрнута — чек, «пока ждёте», редкие действия, шаги рейса, ближайшие рейсы.
 * Новый этап — шторка снова на половине: водитель сразу видит, что изменилось.
 * Вызов на КПП и режим вождения — свои экраны поверх карты: шторку на это время прячем,
 * чтобы её заголовок не просвечивал над карточкой вызова.
 */
import type { DriverNotificationDTO, VisitDTO } from '@tz/shared';
import { useEffect, useState } from 'react';
import { useT } from '@/lib/i18n';
import { BreakdownSheet } from '../../components/BreakdownSheet';
import { DelaySheet } from '../../components/DelaySheet';
import { FreshnessNote } from '../../components/FreshnessNote';
import { GpsNotice } from '../../components/GpsNotice';
import { OverloadWarning } from '../../components/OverloadWarning';
import { ParkingCard } from '../../components/ParkingCard';
import { usePromptKind } from '../../components/PromptHost';
import { ReasonLine } from '../../components/ReasonLine';
import { ReleaseSheet } from '../../components/ReleaseSheet';
import { SafetyPromise } from '../../components/SafetyPromise';
import { StageTimeline } from '../../components/StageTimeline';
import { useInstructionCopy } from '../../components/StatusHero';
import { StopCheckSheet } from '../../components/StopCheckSheet';
import { MoreActions, QuickActions, TripPrimary, useTripActions, type VisitSheet } from '../../components/VisitActions';
import { VisitFacts } from '../../components/VisitFacts';
import { WeightReceiptCard } from '../../components/WeightReceiptCard';
import { useVisitView } from '../../hooks/useVisitView';
import { useOutbox, type OutboxEntry } from '../../storage/outbox';
import { MapTopBar } from '../chrome/MapTopBar';
import { StatusPill, useTripPill } from '../chrome/StatusPill';
import { BottomSheet } from '../sheet/BottomSheet';
import type { SheetSnap } from '../sheet/snap';
import { useTripMap } from '../TripMapLayout';
import { LiveWeight } from './LiveWeight';
import { NavigatorSheet } from './NavigatorSheet';
import { RoadTrailing, SheetHeader, StatusLines, UpcomingTrips } from './SheetParts';
import { TripReceipt } from './TripReceipt';

/**
 * Сервер просит подтвердить «Еду», а водитель ещё не ответил. Нажатое без связи «Еду» (в очереди)
 * — уже ответ: дальше главная кнопка снова «Я выехал».
 */
function isConfirmRequested(
  visit: VisitDTO,
  notifications: readonly DriverNotificationDTO[],
  outbox: readonly OutboxEntry[],
): boolean {
  return (
    visit.status === 'booked' &&
    visit.times.confirmedAt === null &&
    notifications.some((n) => n.visitId === visit.id && n.kind === 'confirm_request') &&
    !outbox.some((entry) => entry.action.kind === 'confirm' && entry.action.visitId === visit.id)
  );
}

export interface ActiveTripSheetProps {
  visit: VisitDTO;
  upcoming: readonly VisitDTO[];
  notifications: readonly DriverNotificationDTO[];
  /** Когда получены данные рейса (реальное время) — для пометки «данные на 10:42». */
  dataAt: number;
}

export function ActiveTripSheet({ visit, upcoming, notifications, dataAt }: ActiveTripSheetProps) {
  const t = useT();
  const { topReserve, setCover } = useTripMap();
  const view = useVisitView(visit);
  const copy = useInstructionCopy(visit, view, notifications);
  const pill = useTripPill(visit, view, notifications);
  const [sheet, setSheet] = useState<VisitSheet | null>(null);
  const [snap, setSnap] = useState<SheetSnap>('half');
  const outbox = useOutbox();
  const prompt = usePromptKind(visit);
  const driving = prompt === 'driving';
  const covered = prompt === 'call' || driving;
  const actions = useTripActions({ visit, view, confirmRequested: isConfirmRequested(visit, notifications, outbox), onOpenSheet: setSheet });
  const close = () => setSheet(null);
  const { kind } = view;
  const done = kind === 'done';
  const parked = kind === 'wait' || kind === 'standby';
  // Чек — когда он полный: «ждём второго взвешивания» в двух строках водителю ничего не даёт.
  const receipt = visit.weights.secondKg !== null && !done;

  useEffect(() => {
    setSnap('half');
  }, [kind, visit.id]);

  // Вызов, режим вождения или новый этап важнее открытого листа действий: закрываем лист, иначе он
  // всплывёт снова, когда вызов уйдёт, а водитель уже не помнит, о чём он был.
  useEffect(() => {
    if (covered) setSheet(null);
  }, [covered]);
  useEffect(() => {
    setSheet(null);
  }, [visit.status, visit.id]);

  return (
    <>
      {/* В режиме вождения своя крупная плашка (DrivingOverlay); под вызовом плашка видна сквозь затемнение. */}
      <MapTopBar pill={<StatusPill content={pill} />} hidden={driving} />
      <BottomSheet
        hidden={covered}
        label={copy.label}
        // За рулём шторка свёрнута: карта открыта, камера целится выше нижней панели режима вождения.
        snap={driving ? 'collapsed' : snap}
        onSnapChange={setSnap}
        topReserve={topReserve}
        onCoverChange={setCover}
        header={<SheetHeader title={done ? t('driver.trip.doneTitle') : copy.title} trailing={kind === 'drive' ? <RoadTrailing visit={visit} now={view.now} /> : undefined} />}
        footer={actions.primary || actions.primaryHint ? <TripPrimary actions={actions} /> : null}
      >
        <div className="flex flex-col gap-5 px-4 pb-6 pt-1">
          {done ? (
            <TripReceipt visit={visit} />
          ) : (
            <>
              <StatusLines sub={copy.sub} detail={copy.detail} />
              <ReasonLine visit={visit} notifications={notifications} />
              <OverloadWarning visit={visit} notifications={notifications} />
              {/* Живой вес — как только весы показывают свою машину (статус меняется, когда вес записан). */}
              <LiveWeight visit={visit} />
              <QuickActions actions={actions} />
              <div className="flex flex-col gap-3">
                <VisitFacts visit={visit} view={view} bare />
                {/* «Не потеряю ли я место?» — одно спокойное обещание на этапе, где этот страх сильнее всего. */}
                <SafetyPromise kind={kind} />
              </div>
              {receipt && <WeightReceiptCard visit={visit} variant="inset" />}
              {parked && <ParkingCard visit={visit} now={view.now} />}
            </>
          )}
          <MoreActions actions={actions} />
          {!done && <StageTimeline visit={visit} bare />}
          <div className="flex flex-col empty:hidden">
            <GpsNotice visit={visit} now={view.now} />
            <FreshnessNote at={dataAt} />
          </div>
          <UpcomingTrips visits={upcoming} />
        </div>
      </BottomSheet>

      <DelaySheet visit={visit} open={sheet === 'delay'} onClose={close} />
      <BreakdownSheet visit={visit} open={sheet === 'breakdown'} onClose={close} />
      <ReleaseSheet visit={visit} open={sheet === 'release'} onClose={close} />
      <StopCheckSheet visit={visit} notificationId={null} open={sheet === 'stopCheck'} onClose={close} />
      <NavigatorSheet open={sheet === 'navigator'} onClose={close} />
    </>
  );
}
