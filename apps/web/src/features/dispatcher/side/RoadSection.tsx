/**
 * «В пути»: сначала те, кто не успевает или может опоздать (с причиной словами), успевающие —
 * одной строкой со счётчиком (раскрываются по нажатию). Приезд — окном «10:20–10:40», а не минутой.
 */
import { MINUTE, type VisitDTO } from '@tz/shared';
import { ChevronDown, CircleAlert, CircleCheck, Navigation, TriangleAlert, type LucideIcon } from 'lucide-react';
import { memo, useMemo, useState } from 'react';
import { useBootstrap } from '@/lib/bootstrap';
import { useT } from '@/lib/i18n';
import { usePlantNow } from '@/lib/store';
import { useFormat } from '@/lib/useFormat';
import { Badge, cn, PlateBadge, TONE_TEXT, type Tone } from '@/ui';
import { MaterialDot } from '../components/MaterialDot';
import { Section } from '../components/Section';
import { useDispatcherData } from '../data/snapshot';
import { useMapFocus } from '../map/mapFocus';
import { minutesLate, onTheWay } from '../model/board';

function useArrivalText(): (visit: VisitDTO) => string {
  const t = useT();
  const f = useFormat();
  return (visit) => {
    const { p10At, p90At, at } = visit.eta;
    if (p10At !== null && p90At !== null) return t('dispatcher.road.arrives', { range: f.window(p10At, p90At) });
    if (at !== null) return t('dispatcher.road.arrivesAt', { time: f.time(at) });
    return t('dispatcher.road.noEta');
  };
}

/**
 * Почему в группе «не успевают / могут опоздать» — словами. Опоздание в пределах допуска
 * (settings.graceMin) называем прямо: «позже окна на 10 мин, в пределах допуска 15 мин».
 */
function useTroubleText(): (visit: VisitDTO) => string | null {
  const t = useT();
  const f = useFormat();
  const { settings } = useBootstrap();
  return (visit) => {
    if (visit.breakdownAt !== null) return t('dispatcher.road.breakdown');
    const notes: string[] = [];
    const late = minutesLate(visit);
    if (late !== null) {
      notes.push(
        late <= settings.graceMin
          ? t('dispatcher.road.inGrace', { duration: f.minutes(late), grace: f.minutes(settings.graceMin) })
          : t('dispatcher.road.lateBy', { duration: f.minutes(late) }),
      );
    }
    if (visit.eta.stopped) notes.push(t('dispatcher.road.stopped'));
    if (visit.delayReportedMin !== null) {
      notes.push(visit.delayReportedMin > 0 ? t('dispatcher.road.delay', { duration: f.minutes(visit.delayReportedMin) }) : t('dispatcher.road.delayUnknown'));
    }
    return notes.length ? notes.join(' · ') : null;
  };
}

/**
 * Строка машины в пути. Первая строка — только номер и время приезда (их ищут глазами),
 * вторая — груз, окно и расстояние с переносом: на ноутбуке ничего не обрезается многоточием.
 */
function RoadRowBase({ visit, tone }: { visit: VisitDTO; tone: Tone }) {
  const t = useT();
  const f = useFormat();
  const { materialName } = useBootstrap();
  const { showVisit } = useMapFocus();
  const arrival = useArrivalText();
  const trouble = useTroubleText();
  const note = tone === 'success' ? null : trouble(visit);
  const cargo = materialName(visit.materialId);
  const window =
    visit.slotStart !== null && visit.slotEnd !== null ? t('dispatcher.road.window', { window: f.window(visit.slotStart, visit.slotEnd) }) : t('dispatcher.road.noWindow');
  const distance = visit.eta.distanceKm !== null ? t('dispatcher.road.km', { km: f.number(visit.eta.distanceKm) }) : null;
  const details = [cargo, window, distance, visit.eta.source === 'gps' ? null : t('dispatcher.road.noGps')].filter(Boolean).join(' · ');
  return (
    <li>
      <button type="button" onClick={() => showVisit(visit.id)} className="flex w-full flex-col gap-0.5 px-3.5 py-1.5 text-left hover:bg-surface-2">
        <span className="flex w-full flex-wrap items-center gap-x-2 gap-y-0.5">
          <PlateBadge plate={visit.plate} size="sm" />
          <span className="ml-auto text-xs font-semibold text-ink">{arrival(visit)}</span>
        </span>
        <span className="flex items-start gap-1.5 text-xs text-ink-muted">
          <MaterialDot materialId={visit.materialId} className="mt-[0.1875rem]" />
          <span className="min-w-0">{details}</span>
        </span>
        {note && <span className={cn('text-xs font-semibold', TONE_TEXT[tone])}>{note}</span>}
      </button>
    </li>
  );
}

const RoadRow = memo(RoadRowBase);

function Group({ icon: Icon, tone, title, visits }: { icon: LucideIcon; tone: Tone; title: string; visits: readonly VisitDTO[] }) {
  if (visits.length === 0) return null;
  return (
    <div>
      <p className={cn('flex items-center gap-1.5 px-3.5 pt-2 text-xs font-bold uppercase tracking-wide', TONE_TEXT[tone])}>
        <Icon aria-hidden="true" className="size-3.5" />
        {title} · {visits.length}
      </p>
      <ul>
        {visits.map((v) => (
          <RoadRow key={v.id} visit={v} tone={tone} />
        ))}
      </ul>
    </div>
  );
}

/** Следующая запись, если в пути никого: «Следующая запись — на 11:00». */
function useNextBooking(visits: readonly VisitDTO[], now: number): number | null {
  return useMemo(() => {
    const starts = visits.filter((v) => v.status === 'booked' && v.slotStart !== null && v.slotStart >= now - 30 * MINUTE).map((v) => v.slotStart!);
    return starts.length ? Math.min(...starts) : null;
  }, [visits, now]);
}

export function RoadSection() {
  const t = useT();
  const f = useFormat();
  const now = usePlantNow(60_000);
  const { settings } = useBootstrap();
  const { snapshot } = useDispatcherData();
  const [showOnTime, setShowOnTime] = useState(false);
  const groups = useMemo(
    () => onTheWay(snapshot.visits, { pLateThreshold: settings.pLateThreshold, graceMin: settings.graceMin }),
    [snapshot.visits, settings.pLateThreshold, settings.graceMin],
  );
  const nextBooking = useNextBooking(snapshot.visits, now);
  const total = groups.late.length + groups.atRisk.length + groups.onTime.length;
  const troubled = groups.late.length + groups.atRisk.length;

  return (
    <Section
      icon={Navigation}
      title={t('dispatcher.road.title')}
      meta={
        <>
          {total > 0 && <Badge tone="info">{total}</Badge>}
          {troubled > 0 && (
            <Badge tone="warning" variant="solid" icon={<TriangleAlert aria-hidden="true" />}>
              {troubled}
            </Badge>
          )}
        </>
      }
    >
      {total === 0 ? (
        <div className="px-3.5 py-2.5">
          <p className="font-semibold text-ink">{t('dispatcher.road.empty')}</p>
          <p className="text-sm text-ink-muted">{nextBooking !== null ? t('dispatcher.road.emptyNext', { time: f.time(nextBooking) }) : t('dispatcher.road.emptyNone')}</p>
        </div>
      ) : (
        <div className="pb-1.5">
          <Group icon={CircleAlert} tone="danger" title={t('dispatcher.road.late')} visits={groups.late} />
          <Group icon={TriangleAlert} tone="warning" title={t('dispatcher.road.atRisk')} visits={groups.atRisk} />
          {groups.onTime.length > 0 && (
            <div>
              <button
                type="button"
                aria-expanded={showOnTime}
                onClick={() => setShowOnTime((v) => !v)}
                className="flex w-full items-center gap-1.5 px-3.5 pt-2 text-xs font-bold uppercase tracking-wide text-success-ink"
              >
                <CircleCheck aria-hidden="true" className="size-3.5" />
                {t('dispatcher.road.onTime')} · {groups.onTime.length}
                <span className="ml-auto inline-flex items-center gap-0.5 font-semibold normal-case text-ink-muted">
                  {t(showOnTime ? 'dispatcher.road.hideOnTime' : 'dispatcher.road.showOnTime')}
                  <ChevronDown aria-hidden="true" className={cn('size-3.5 transition-transform', showOnTime && 'rotate-180')} />
                </span>
              </button>
              {showOnTime && (
                <ul>
                  {groups.onTime.map((v) => (
                    <RoadRow key={v.id} visit={v} tone="success" />
                  ))}
                </ul>
              )}
            </div>
          )}
        </div>
      )}
    </Section>
  );
}
