/**
 * «Окна на сегодня» — вкладка правой панели: окна сверху вниз по времени, у каждого — сколько записано
 * из скольких и машины. Текущее окно подсвечено, список сам прокручивается к нему.
 */
import { useEffect, useMemo, useRef } from 'react';
import { CalendarClock } from 'lucide-react';
import { useBootstrap } from '@/lib/bootstrap';
import { useT } from '@/lib/i18n';
import { usePlantNow } from '@/lib/store';
import { useFormat } from '@/lib/useFormat';
import { cn, LoadBar } from '@/ui';
import { Section } from '../components/Section';
import { VisitChip } from '../components/VisitChip';
import { useDispatcherData } from '../data/snapshot';
import { useMapFocus } from '../map/mapFocus';
import { buildTimeline, currentRowIndex, windowsFromSettings, type WindowRow } from '../model/timeline';

const TICK_MS = 15_000;

function Row({ row, now, current, onOpen }: { row: WindowRow; now: number; current: boolean; onOpen: (id: string) => void }) {
  const t = useT();
  const f = useFormat();
  const past = now >= row.end;
  return (
    <li
      data-current={current || undefined}
      aria-current={current ? 'time' : undefined}
      className={cn('flex flex-col gap-1.5 border-b border-line px-3.5 py-2.5 last:border-b-0', past && 'bg-surface-2/60 opacity-70', current && 'bg-primary-soft/70')}
    >
      <div className="flex items-center gap-2">
        <time dateTime={new Date(row.start).toISOString()} className={cn('font-mono text-sm font-bold', past ? 'text-ink-subtle' : 'text-ink')}>
          {f.window(row.start, row.end)}
        </time>
        {current && <span className="rounded bg-danger px-1 text-[0.625rem] font-bold uppercase leading-4 text-white">{t('dispatcher.windows.now')}</span>}
        <span className="ml-auto text-xs font-semibold tabular-nums text-ink-muted">
          {row.booked >= row.capacity ? t('dispatcher.windows.full') : t('dispatcher.windows.capacity', { booked: row.booked, capacity: row.capacity })}
        </span>
      </div>
      <LoadBar booked={row.booked} capacity={row.capacity} size="sm" showLabel={false} />
      {row.visits.length > 0 && (
        <div className="flex flex-wrap gap-1">
          {row.visits.map((visit) => (
            <VisitChip key={visit.id} visit={visit} onOpen={onOpen} />
          ))}
        </div>
      )}
    </li>
  );
}

export function WindowsList() {
  const t = useT();
  const { settings } = useBootstrap();
  const { snapshot } = useDispatcherData();
  const { showVisit } = useMapFocus();
  const now = usePlantNow(TICK_MS);
  const listRef = useRef<HTMLOListElement>(null);

  const slots = useMemo(
    () => (snapshot.slots.length > 0 ? snapshot.slots : windowsFromSettings(snapshot.clock.now, settings)),
    [snapshot.slots, snapshot.clock.now, settings],
  );
  const timeline = useMemo(() => buildTimeline(slots, snapshot.visits), [slots, snapshot.visits]);
  const index = currentRowIndex(timeline.rows, now);
  const current = timeline.rows[index];
  const isNow = current !== undefined && now >= current.start && now < current.end;

  useEffect(() => {
    const cell = listRef.current?.querySelector<HTMLElement>('[data-current]');
    cell?.scrollIntoView({ block: 'start' });
  }, [index]);

  return (
    <Section icon={CalendarClock} title={t('dispatcher.windows.title')}>
      {timeline.unslotted.length > 0 && (
        <div title={t('dispatcher.windows.unslottedHint')} className="flex flex-col gap-1.5 border-b border-line bg-warning-soft/50 px-3.5 py-2.5">
          <span className="text-sm font-bold text-warning-ink">{t('dispatcher.windows.unslotted')}</span>
          <div className="flex flex-wrap gap-1">
            {timeline.unslotted.map((visit) => (
              <VisitChip key={visit.id} visit={visit} onOpen={showVisit} />
            ))}
          </div>
        </div>
      )}
      {timeline.rows.length === 0 ? (
        <p className="px-3.5 py-3 text-sm text-ink-muted">{t('dispatcher.windows.empty')}</p>
      ) : (
        <ol ref={listRef}>
          {timeline.rows.map((row, i) => (
            <Row key={row.start} row={row} now={now} current={i === index && isNow} onOpen={showVisit} />
          ))}
        </ol>
      )}
    </Section>
  );
}
