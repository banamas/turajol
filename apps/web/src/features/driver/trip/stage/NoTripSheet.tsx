/**
 * Рейса нет: карта на заводе, в шторке — «Записаться на окно» и, если был, последний рейс.
 * Загрузка — скелет строки статуса, ошибка — что случилось и что делать, без пустого экрана.
 */
import { CalendarPlus } from 'lucide-react';
import { useState } from 'react';
import { useNavigate } from 'react-router';
import { useT } from '@/lib/i18n';
import { Skeleton } from '@/ui';
import { useHistory } from '../../hooks/useTrips';
import { driverPaths } from '../../routes';
import { DButton } from '../../ui';
import { MapTopBar } from '../chrome/MapTopBar';
import { StatusPill, useIdlePill } from '../chrome/StatusPill';
import { BottomSheet } from '../sheet/BottomSheet';
import { useTripMap } from '../TripMapLayout';
import type { SheetSnap } from '../sheet/snap';
import { SheetHeader, UpcomingTrips } from './SheetParts';

function BookButton() {
  const t = useT();
  const navigate = useNavigate();
  return (
    <div className="px-4 pb-3 pt-2">
      <DButton block icon={<CalendarPlus />} onClick={() => navigate(driverPaths.book())}>
        {t('driver.map.book')}
      </DButton>
    </div>
  );
}

export function NoTripSheet() {
  const t = useT();
  const pill = useIdlePill();
  const { topReserve, setCover } = useTripMap();
  const [snap, setSnap] = useState<SheetSnap>('half');
  const history = useHistory();
  const last = history.data?.find((visit) => visit.status === 'completed');
  return (
    <>
      <MapTopBar pill={<StatusPill content={pill} />} />
      <BottomSheet
        label={t('driver.home.title')}
        snap={snap}
        onSnapChange={setSnap}
        topReserve={topReserve}
        onCoverChange={setCover}
        header={<SheetHeader title={t(last ? 'driver.home.empty.titleNext' : 'driver.home.empty.title')} />}
        footer={<BookButton />}
      >
        <div className="flex flex-col gap-5 px-4 pb-6 pt-1">
          <p className="text-ink-muted">{t('driver.home.empty.body')}</p>
          {last && <UpcomingTrips visits={[last]} title={t('driver.home.lastTrip')} />}
        </div>
      </BottomSheet>
    </>
  );
}

/** Пока рейс грузится: та же шторка, вместо текста — скелет. */
export function LoadingSheet() {
  const t = useT();
  const { topReserve, setCover } = useTripMap();
  return (
    <>
      <MapTopBar pill={<Skeleton className="h-12 rounded-full" />} />
      <BottomSheet
        label={t('common.state.loading')}
        snap="collapsed"
        onSnapChange={() => undefined}
        topReserve={topReserve}
        onCoverChange={setCover}
        header={
          <div aria-hidden="true" className="flex flex-col gap-2 px-4 pb-4">
            <Skeleton className="h-7 w-3/4 rounded-lg" />
            <Skeleton className="h-5 w-1/2 rounded-lg" />
          </div>
        }
        footer={null}
      >
        <div />
      </BottomSheet>
    </>
  );
}

/** Рейс не загрузился, а сохранённой копии нет. */
export function ErrorSheet() {
  const t = useT();
  const pill = useIdlePill();
  const { topReserve, setCover } = useTripMap();
  return (
    <>
      <MapTopBar pill={<StatusPill content={pill} />} />
      <BottomSheet
        label={t('driver.home.loadError')}
        snap="half"
        onSnapChange={() => undefined}
        topReserve={topReserve}
        onCoverChange={setCover}
        header={<SheetHeader title={t('driver.home.loadError')} />}
        footer={<BookButton />}
      >
        <p className="px-4 pb-6 text-ink-muted">{t('common.errors.body')}</p>
      </BottomSheet>
    </>
  );
}
