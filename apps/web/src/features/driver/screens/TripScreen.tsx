/**
 * «Итоги рейса» (из истории и из квитанции на карте): квитанция как в Kaspi — галочка, нетто крупно,
 * по накладной и итог одной строкой, время на заводе и выезд; ниже — чек взвешивания (брутто, тара),
 * рейс, груз и отметки времени по шагам — для расчётов с заказчиком и споров о весе. Каждая цифра — один раз.
 */
import type { VisitDTO } from '@tz/shared';
import { CalendarPlus, FileQuestion } from 'lucide-react';
import { useLocation, useParams } from 'react-router';
import { useBootstrap } from '@/lib/bootstrap';
import { useT } from '@/lib/i18n';
import { getPlantNow } from '@/lib/store';
import { useFormat } from '@/lib/useFormat';
import { PlateBadge, Skeleton, VisitStatusPill } from '@/ui';
import { ScreenLayout } from '../components/ScreenLayout';
import { WeightReceiptCard } from '../components/WeightReceiptCard';
import { TripReceipt } from '../trip/stage/TripReceipt';
import { useTrip } from '../hooks/useTrips';
import { driverPaths, type TripRouteState } from '../routes';
import { DButtonLink, Empty, FactList, FactRow, Panel, PanelHeading } from '../ui';

const TIME_STEPS = [
  'bookedAt',
  'departedAt',
  'arrivedAt',
  'gateInAt',
  'weigh1At',
  'weigh2At',
  'gateOutAt',
] as const;

function isTripState(value: unknown): value is TripRouteState {
  return typeof value === 'object' && value !== null && 'celebrate' in value;
}

function TripDetails({ visit }: { visit: VisitDTO }) {
  const t = useT();
  const { materialName } = useBootstrap();
  return (
    <Panel>
      <FactList>
        <FactRow label={t('driver.facts.trip', { number: visit.number })}>
          <PlateBadge plate={visit.plate} size="sm" />
        </FactRow>
        {/* «Завершён» уже сказан крупно в итоге рейса — плашку не дублируем. */}
        {visit.status !== 'completed' && (
          <FactRow label={t('driver.trip.status')}>
            <VisitStatusPill status={visit.status} />
          </FactRow>
        )}
        <FactRow label={t('driver.trip.material')} numeric={false}>
          {materialName(visit.materialId)}
        </FactRow>
        {visit.supplierName && (
          <FactRow
            label={t(visit.direction === 'inbound' ? 'driver.trip.supplierIn' : 'driver.trip.supplierOut')}
            numeric={false}
          >
            {visit.supplierName}
          </FactRow>
        )}
        {visit.waybillNumber && (
          <FactRow label={t('driver.trip.waybill')} numeric={false}>
            {visit.waybillNumber}
          </FactRow>
        )}
      </FactList>
    </Panel>
  );
}

function TripTimes({ visit }: { visit: VisitDTO }) {
  const t = useT();
  const f = useFormat();
  const now = getPlantNow();
  const steps = TIME_STEPS.flatMap((step) => {
    const at = visit.times[step];
    return at === null ? [] : [{ step, at }];
  });
  if (steps.length === 0) return null;
  // День пишем один раз в заголовке, а у отметок — только время (если рейс не перешёл через полночь).
  const firstAt = steps[0]?.at ?? null;
  const day = firstAt === null ? null : f.dayLabel(firstAt, now);
  const stamp = (at: number) => (f.dayLabel(at, now) === day ? f.time(at) : f.dateTime(at, now));
  return (
    <Panel as="section" aria-label={t('driver.trip.times')}>
      <PanelHeading title={day === null ? t('driver.trip.times') : t('driver.trip.timesOn', { day })} />
      <FactList>
        {steps.map(({ step, at }) => (
          <FactRow key={step} label={t(`driver.trip.step.${step}`)}>
            {stamp(at)}
          </FactRow>
        ))}
      </FactList>
    </Panel>
  );
}

export function TripScreen() {
  const t = useT();
  const { visitId } = useParams();
  const location = useLocation();
  const { visit, loading } = useTrip(visitId);
  // Открыт в момент завершения рейса — вежливость одной строкой внизу.
  const celebrate = isTripState(location.state) && location.state.celebrate;

  if (visit === null) {
    return (
      <ScreenLayout kind="sub" title={t('driver.history.title')} backTo={driverPaths.history} titleHidden={!loading}>
        {loading ? (
          <Skeleton className="h-72 rounded-xl" />
        ) : (
          <Empty
            size="lead"
            icon={FileQuestion}
            title={t('driver.common.notFound')}
            description={t('driver.common.notFoundBody')}
            action={
              <DButtonLink to={driverPaths.home} variant="secondary" size="regular">
                {t('driver.common.toHome')}
              </DButtonLink>
            }
          />
        )}
      </ScreenLayout>
    );
  }

  const completed = visit.status === 'completed';
  return (
    <ScreenLayout
      kind="sub"
      title={t('driver.trip.title', { number: visit.number })}
      titleHidden={completed}
      backTo={driverPaths.history}
      // Сразу после рейса следующий шаг водителя — новая запись: одна кнопка внизу, как на «Мой рейс».
      footer={
        completed && celebrate ? (
          <DButtonLink to={driverPaths.book(visit.plate)} replace block icon={<CalendarPlus />}>
            {t('driver.actions.bookAgain')}
          </DButtonLink>
        ) : undefined
      }
    >
      {completed && (
        <Panel>
          <TripReceipt visit={visit} showTitle />
        </Panel>
      )}
      {/* Итог (нетто, накладная, вердикт) — в квитанции выше; в чеке — только брутто и тара. */}
      <WeightReceiptCard visit={visit} compact={completed} />
      <TripDetails visit={visit} />
      <TripTimes visit={visit} />
      {completed && celebrate && <p className="d-caption px-1 text-center text-ink-muted">{t('driver.trip.thanks')}</p>}
    </ScreenLayout>
  );
}
