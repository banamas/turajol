/**
 * Части шторки рейса: строка статуса (видна всегда), пояснение под ней, ближайшие рейсы.
 */
import type { VisitDTO } from '@tz/shared';
import { MINUTE } from '@tz/shared';
import type { ReactNode } from 'react';
import { useT } from '@/lib/i18n';
import { useFormat } from '@/lib/useFormat';
import { VisitRow } from '../../components/VisitRow';
import { tidy } from '../../lib/typography';
import { roadLeft } from '../../model/tripPill';
import { ListGroup, SectionTitle } from '../../ui';

/** Строка статуса: глагол крупно («Встаньте на место 14»), справа — срок, если он главный. */
export function SheetHeader({ title, trailing }: { title: string; trailing?: ReactNode }) {
  return (
    <div className="flex items-start gap-3 px-4 pb-3">
      <h2 aria-live="polite" className="d-title min-w-0 flex-1 hyphens-auto font-bold [overflow-wrap:anywhere]">
        {tidy(title)}
      </h2>
      {trailing}
    </div>
  );
}

/** В пути справа от статуса — сколько ещё ехать: «31 мин» крупно, «38 км» под ним. */
export function RoadTrailing({ visit, now }: { visit: VisitDTO; now: number }) {
  const t = useT();
  const f = useFormat();
  const { km, minutes } = roadLeft(visit.eta, now);
  if (minutes === null && km === null) return null;
  return (
    <p className="flex shrink-0 flex-col items-end leading-tight">
      {minutes !== null && <span className="d-num text-[1.375rem] font-bold leading-7 text-ink">{f.duration(minutes * MINUTE)}</span>}
      {km !== null && <span className="d-caption d-num text-ink-muted">{t('driver.map.km', { km: f.number(km, km < 10 ? 1 : 0) })}</span>}
    </p>
  );
}

/** Пояснение под статусом: срок («через 35 мин») и одна фраза о том, чего нет в цифрах. */
export function StatusLines({ sub, detail }: { sub: string | null; detail: string | null }) {
  if (!sub && !detail) return null;
  return (
    <div className="flex flex-col gap-0.5">
      {sub && <p className="d-num font-semibold text-ink">{tidy(sub)}</p>}
      {detail && <p className="text-ink-muted">{tidy(detail)}</p>}
    </div>
  );
}

/** Следующие записи — списком, как в «Записях». */
export function UpcomingTrips({ visits, title }: { visits: readonly VisitDTO[]; title?: string }) {
  const t = useT();
  if (visits.length === 0) return null;
  const heading = title ?? t('driver.home.upcoming');
  return (
    <section aria-label={heading}>
      <SectionTitle>{heading}</SectionTitle>
      <ListGroup>
        {visits.map((item) => (
          <VisitRow key={item.id} visit={item} />
        ))}
      </ListGroup>
    </section>
  );
}
