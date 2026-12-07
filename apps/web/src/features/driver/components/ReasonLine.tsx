import { MINUTE, type DriverNotificationDTO, type VisitDTO } from '@tz/shared';
import { ChevronDown, Info } from 'lucide-react';
import { useId, useState } from 'react';
import { useBootstrap } from '@/lib/bootstrap';
import { useT, type TFunction } from '@/lib/i18n';
import type { Formatter } from '@/lib/format';
import { useFormat } from '@/lib/useFormat';
import { cn } from '@/ui';
import { pickReasonLine, type ReasonLine as Line } from '../model/reasonLine';
import { useMoment } from '../hooks/useMoment';
import { tidy } from '../lib/typography';

interface Text {
  /** Что случилось. */
  what: string;
  /** Что это значит для водителя. */
  meaning: string | null;
}

interface TextDeps {
  t: TFunction;
  f: Formatter;
  windowOf: (start: number) => string;
  moment: (ms: number) => string;
}

function delayWhat({ t, f }: TextDeps, minutes: number | null): string {
  return minutes === null
    ? t('driver.why.delayNoMinutes')
    : t('driver.why.delay', { minutes: f.minutes(minutes) });
}

function textOf(line: Line, deps: TextDeps): Text {
  const { t, windowOf, moment } = deps;
  switch (line.kind) {
    case 'moved_later': {
      if (line.toSlotStart === null) {
        return { what: t('driver.why.noFreeWindow'), meaning: t('driver.why.noFreeWindowMeaning') };
      }
      const what =
        line.fromSlotStart === null
          ? t('driver.why.movedLaterNoFrom')
          : t('driver.why.movedLater', { from: windowOf(line.fromSlotStart) });
      const cause = line.reason === null ? '' : `${t(`driver.reasons.${line.reason}`)} `;
      return { what, meaning: `${cause}${t('driver.why.placeKept')}` };
    }
    case 'moved_earlier':
      return {
        what: t('driver.why.movedEarlier', { from: windowOf(line.fromSlotStart) }),
        meaning: t('driver.why.movedEarlierMeaning'),
      };
    case 'changed':
      return {
        what: t('driver.why.changed', { from: windowOf(line.fromSlotStart) }),
        meaning: t('driver.why.placeKept'),
      };
    case 'delay_kept':
      return {
        what: delayWhat(deps, line.minutes),
        meaning: t(line.pending ? 'driver.why.delayPending' : 'driver.why.delayKept'),
      };
    case 'delay_moved':
      return { what: delayWhat(deps, line.minutes), meaning: t('driver.why.delayMoved') };
    case 'breakdown':
      return {
        what: t('driver.why.breakdown'),
        meaning:
          line.priorityUntil === null
            ? t('driver.why.breakdownMeaningNoUntil')
            : t('driver.why.breakdownMeaning', { until: moment(line.priorityUntil) }),
      };
    case 'breakdown_resolved':
      return { what: t('driver.why.breakdownResolved'), meaning: t('driver.why.breakdownResolvedMeaning') };
    case 'offer_expired':
      return { what: t('driver.why.offerExpired'), meaning: t('driver.why.offerExpiredMeaning') };
    case 'call_expired':
      return { what: t('driver.why.callExpired'), meaning: t('driver.why.callExpiredMeaning') };
    case 'standby':
      return { what: t('driver.why.standby'), meaning: t('driver.why.standbyMeaning') };
    case 'priority':
      return { what: t(`driver.why.${line.reason}`), meaning: t(`driver.why.${line.reason}Meaning`) };
    case 'hold':
      if (line.reason !== null) return { what: t(`driver.why.hold.${line.reason}`), meaning: null };
      return line.text === null
        ? { what: '', meaning: null }
        : { what: t('driver.why.hold.other', { text: line.text }), meaning: null };
  }
}

/**
 * «Почему так» под статусом — одна строка с иконкой «i»: что случилось («Окно перенесли — было 09:00–09:30.»).
 * Что это значит для водителя («По дороге и пробкам вы не успевали… Место за вами.») — по нажатию.
 * Объяснённое ожидание переносится легче (Майстер), а видимая работа системы вызывает доверие.
 */
export function ReasonLine({
  visit,
  notifications,
}: {
  visit: VisitDTO;
  notifications: readonly DriverNotificationDTO[];
}) {
  const t = useT();
  const f = useFormat();
  const { settings } = useBootstrap();
  const when = useMoment();
  const [open, setOpen] = useState(false);
  const detailsId = useId();
  const line = pickReasonLine(visit, notifications);
  if (line === null) return null;
  const { what, meaning } = textOf(line, {
    t,
    f,
    windowOf: (start) => when.window(start, start + settings.slotMinutes * MINUTE),
    moment: when.moment,
  });
  if (what === '') return null;
  const whatText = tidy(what);

  // Серая строка, а не цветная плашка: цветной акцент на экране один — статус над ней.
  const icon = <Info aria-hidden="true" className="mt-0.5 size-5 shrink-0 text-ink-muted" />;
  if (meaning === null) {
    return (
      <p className="flex items-start gap-2 rounded-xl border border-line bg-surface px-3 py-2.5 font-medium text-ink">
        {icon}
        <span className="min-w-0">{whatText}</span>
      </p>
    );
  }
  return (
    <div className="rounded-xl border border-line bg-surface text-ink">
      <button
        type="button"
        aria-expanded={open}
        aria-controls={detailsId}
        onClick={() => setOpen((value) => !value)}
        className="flex min-h-12 w-full items-start gap-2 px-3 py-2.5 text-left font-medium"
      >
        {icon}
        <span className="min-w-0 flex-1">{whatText}</span>
        <ChevronDown
          aria-hidden="true"
          className={cn('mt-0.5 size-5 shrink-0 text-ink-muted transition-transform', open && 'rotate-180')}
        />
      </button>
      {open && (
        <p id={detailsId} className="px-3 pb-3 pl-10 text-ink-muted">
          {tidy(meaning)}
        </p>
      )}
    </div>
  );
}
