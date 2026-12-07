/**
 * Раздел «Записи»: сверху — предстоящие (текущий рейс и следующие записи), ниже — прошлые рейсы,
 * сгруппированные по дням («Сегодня», «Вчера», «23 ноября»). Каждая строка — окно, груз и итог
 * (нетто и вердикт веса); касание открывает чек. Это и доказательная база водителя для расчётов.
 */
import { isFinalStatus, localDateKey, type VisitDTO } from '@tz/shared';
import { CalendarPlus, History } from 'lucide-react';
import { useBootstrap } from '@/lib/bootstrap';
import { useT, type TFunction } from '@/lib/i18n';
import { usePlantNow } from '@/lib/store';
import { ScreenLayout } from '../components/ScreenLayout';
import { VisitRow } from '../components/VisitRow';
import { useCurrentVisit } from '../hooks/useCurrentVisit';
import { useHistory } from '../hooks/useTrips';
import { dayChipDate, dayOptionAt } from '../lib/bookingDays';
import { driverPaths } from '../routes';
import { DButtonLink, Empty, ListGroup, ListSkeleton, SectionTitle } from '../ui';

/** Когда был рейс: выезд с завода, иначе окно, иначе запись. */
function whenOf(visit: VisitDTO): number {
  return visit.times.gateOutAt ?? visit.slotStart ?? visit.times.bookedAt;
}

interface DayGroup {
  key: string;
  title: string;
  visits: VisitDTO[];
}

/** «Сегодня», «Вчера», иначе «23 ноября» — по часам завода. */
function dayTitle(at: number, now: number, t: TFunction, utcOffsetMin: number): string {
  const { offset } = dayOptionAt(at, now, utcOffsetMin);
  if (offset === 0) return t('driver.booking.today');
  if (offset === -1) return t('driver.history.yesterday');
  return dayChipDate(at, t, utcOffsetMin);
}

function groupByDay(visits: readonly VisitDTO[], now: number, t: TFunction, utcOffsetMin: number): DayGroup[] {
  const groups: DayGroup[] = [];
  for (const visit of [...visits].sort((a, b) => whenOf(b) - whenOf(a))) {
    const at = whenOf(visit);
    const key = localDateKey(at, utcOffsetMin);
    const last = groups[groups.length - 1];
    if (last && last.key === key) last.visits.push(visit);
    else groups.push({ key, title: dayTitle(at, now, t, utcOffsetMin), visits: [visit] });
  }
  return groups;
}

function Upcoming({ visits, currentId }: { visits: readonly VisitDTO[]; currentId: string | null }) {
  const t = useT();
  return (
    <section aria-label={t('driver.history.upcoming')}>
      <SectionTitle>{t('driver.history.upcoming')}</SectionTitle>
      <ListGroup>
        {visits.map((visit) => (
          // Текущий рейс открывается на карте («Рейс»), следующие — карточкой записи.
          <VisitRow key={visit.id} visit={visit} withDay to={visit.id === currentId ? driverPaths.home : undefined} />
        ))}
      </ListGroup>
    </section>
  );
}

export function HistoryScreen() {
  const t = useT();
  const { settings } = useBootstrap();
  const now = usePlantNow(60_000);
  const current = useCurrentVisit();
  const history = useHistory();
  const active = current.data?.visit && !isFinalStatus(current.data.visit.status) ? current.data.visit : null;
  const upcoming = [...(active ? [active] : []), ...(current.data?.upcoming ?? [])].filter(
    (visit, index, all) => all.findIndex((other) => other.id === visit.id) === index,
  );
  const upcomingIds = new Set(upcoming.map((visit) => visit.id));
  const past = (history.data ?? []).filter((visit) => !upcomingIds.has(visit.id));
  const groups = groupByDay(past, now, t, settings.utcOffsetMin);
  const loading = history.isPending && current.data === undefined;

  const bookButton =
    active === null ? (
      <DButtonLink to={driverPaths.book()} block icon={<CalendarPlus />}>
        {t('driver.actions.book')}
      </DButtonLink>
    ) : undefined;

  let content;
  if (loading) content = <ListSkeleton rows={4} />;
  else if (upcoming.length === 0 && past.length === 0) {
    content = <Empty icon={History} title={t('driver.history.empty')} description={t('driver.history.emptyBody')} />;
  } else {
    content = (
      <>
        {upcoming.length > 0 && <Upcoming visits={upcoming} currentId={active?.id ?? null} />}
        {groups.map((group) => (
          <section key={group.key} aria-label={group.title}>
            <SectionTitle>{group.title}</SectionTitle>
            <ListGroup>
              {group.visits.map((visit) => (
                <VisitRow key={visit.id} visit={visit} />
              ))}
            </ListGroup>
          </section>
        ))}
        {history.isPending && <ListSkeleton rows={2} />}
      </>
    );
  }

  return (
    <ScreenLayout title={t('driver.history.title')} footer={bookButton}>
      {content}
    </ScreenLayout>
  );
}
