/**
 * «Кто следующий»: кто сейчас на весах и у шлагбаума, затем очередь на въезд в порядке вызова —
 * вызванные (едут к КПП) и ждущие на стоянке. Диспетчер управляет очередью: вызывает любую машину,
 * отзывает вызов, переставляет («выше», «ниже», «первой» — место закрепляется, ИИ его не меняет),
 * сбрасывает ручной порядок и ставит автовызов на паузу.
 */
import type { VisitDTO } from '@tz/shared';
import {
  ChevronDown,
  ChevronsUp,
  ChevronUp,
  ListOrdered,
  Megaphone,
  MoreHorizontal,
  PanelRightOpen,
  PauseCircle,
  Pin,
  Play,
  RotateCcw,
  Scale,
  Sparkles,
  Undo2,
} from 'lucide-react';
import { memo, useCallback, useMemo, useState } from 'react';
import { useBootstrap } from '@/lib/bootstrap';
import { useT } from '@/lib/i18n';
import { usePlantNow } from '@/lib/store';
import { useFormat } from '@/lib/useFormat';
import { Badge, Button, cn, PlateBadge } from '@/ui';
import { MaterialDot } from '../components/MaterialDot';
import { Section } from '../components/Section';
import { useCallsPause, useCallVisit, useQueueMove, useQueueReset, useRecallVisit } from '../data/actions';
import { useDispatcherData } from '../data/snapshot';
import { useOpenVisit } from '../data/visitDrawer';
import { useMapFocus } from '../map/mapFocus';
import { useScales } from '../map/useMapData';
import { callOrder, type QueueEntry } from '../model/board';

/** Сколько машин очереди показывать сразу: остальные — «и ещё N». */
const VISIBLE = 6;
const ON_PLATFORM_KG = 500;

function ScalesNow() {
  const t = useT();
  const { scales: list, scaleName } = useBootstrap();
  const scales = useScales();
  const { showVisit, showObject } = useMapFocus();
  const { visitById } = useDispatcherData();
  return (
    <div className="flex flex-col gap-1 px-3.5 py-2">
      <p className="text-xs font-semibold uppercase tracking-wide text-ink-muted">{t('dispatcher.next.scalesNow')}</p>
      {list.map(({ id }) => {
        const scale = scales[id];
        const visit = scale && scale.visitId && scale.kg >= ON_PLATFORM_KG ? visitById(scale.visitId) : undefined;
        return (
          <div key={id} className="flex items-center gap-2 text-sm">
            <button type="button" onClick={() => showObject(id)} className="inline-flex min-w-0 items-center gap-1.5 font-semibold hover:underline">
              <Scale aria-hidden="true" className="size-4 text-ink-subtle" />
              <span className="truncate">{scaleName(id)}</span>
            </button>
            {visit ? (
              <button type="button" onClick={() => showVisit(visit.id)} className="ml-auto inline-flex items-center gap-1.5">
                <PlateBadge plate={visit.plate} size="sm" />
              </button>
            ) : (
              <span className={cn('ml-auto text-xs font-semibold', scale && !scale.online ? 'text-danger-ink' : 'text-success-ink')}>
                {t(scale && !scale.online ? 'dispatcher.next.scaleOffline' : 'dispatcher.next.scaleFree')}
              </span>
            )}
          </div>
        );
      })}
    </div>
  );
}

interface QueueRowProps {
  entry: QueueEntry;
  /** Главная кнопка «Вызвать» — у первой ждущей, пока никто не едет к КПП. */
  primaryCall: boolean;
  /** Можно ли поднять / опустить среди ждущих на стоянке. */
  canUp: boolean;
  canDown: boolean;
  expanded: boolean;
  onToggle: (id: string) => void;
}

/** Две маленькие стрелки «выше / ниже» одной колонкой — привычный вид ручной сортировки. */
function ReorderArrows({ plate, canUp, canDown, busy, onMove }: { plate: string; canUp: boolean; canDown: boolean; busy: boolean; onMove: (move: 'up' | 'down') => void }) {
  const t = useT();
  const arrow = 'grid h-4 w-7 place-items-center rounded text-ink-subtle hover:bg-surface-3 hover:text-ink disabled:pointer-events-none disabled:opacity-30 [&_svg]:size-3.5';
  return (
    <span className="flex shrink-0 flex-col">
      <button type="button" className={arrow} disabled={!canUp || busy} aria-label={t('dispatcher.queueControl.moveUp', { plate })} title={t('dispatcher.queueControl.up')} onClick={() => onMove('up')}>
        <ChevronUp aria-hidden="true" strokeWidth={2.5} />
      </button>
      <button type="button" className={arrow} disabled={!canDown || busy} aria-label={t('dispatcher.queueControl.moveDown', { plate })} title={t('dispatcher.queueControl.down')} onClick={() => onMove('down')}>
        <ChevronDown aria-hidden="true" strokeWidth={2.5} />
      </button>
    </span>
  );
}

function QueueRowBase({ entry, primaryCall, canUp, canDown, expanded, onToggle }: QueueRowProps) {
  const t = useT();
  const f = useFormat();
  const { materialName } = useBootstrap();
  const { showVisit } = useMapFocus();
  const openVisit = useOpenVisit();
  const call = useCallVisit();
  const recall = useRecallVisit();
  const move = useQueueMove();
  const { visit } = entry;
  const called = visit.status === 'called';
  const pinned = visit.queuePinned === true;
  const busy = call.isPending || recall.isPending || move.isPending;
  const state = called
    ? t('dispatcher.next.called')
    : entry.waitedMin !== null
      ? t('dispatcher.next.waited', { duration: f.minutes(entry.waitedMin) })
      : null;
  return (
    <li className={cn('border-l-2 transition-colors', expanded ? 'border-primary bg-surface-2/70' : pinned ? 'border-primary/50' : 'border-transparent')}>
      <div className="flex items-start gap-2 py-1.5 pl-3 pr-2">
        {/* Закреплённое диспетчером место — синий номер (ИИ его не двигает), вызванная — янтарный. */}
        <span
          title={pinned ? t('dispatcher.queueControl.pinned') : undefined}
          className={cn(
            'mt-1 grid size-6 shrink-0 place-items-center rounded-full text-xs font-bold tabular-nums',
            called ? 'bg-amber text-navy' : pinned ? 'bg-primary text-white' : 'bg-surface-3 text-ink',
          )}
        >
          {entry.position}
          {pinned && <span className="sr-only">{t('dispatcher.queueControl.pinned')}</span>}
        </span>
        <div className="min-w-0 flex-1">
          {/* Номер и управление — одной строкой; груз, состояние и окно ниже — на всю ширину. */}
          <div className="flex min-h-8 items-center gap-1.5">
            <button type="button" onClick={() => showVisit(visit.id)} className="inline-flex min-w-0 items-center">
              <PlateBadge plate={visit.plate} size="sm" />
            </button>
            {visit.standby && <Badge tone="neutral">{t('dispatcher.next.standby')}</Badge>}
            <span className="ml-auto flex shrink-0 items-center gap-0.5">
              {called ? (
                <button
                  type="button"
                  disabled={recall.isPending}
                  onClick={() => recall.mutate({ id: visit.id })}
                  className="inline-flex h-7 items-center gap-1 rounded-md px-2 text-xs font-semibold text-ink-muted hover:bg-surface-3 hover:text-ink disabled:opacity-50"
                >
                  <Undo2 aria-hidden="true" className="size-3.5" />
                  {t('dispatcher.queueControl.recall')}
                </button>
              ) : (
                <>
                  {primaryCall && !expanded && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => call.mutate({ id: visit.id })}
                      className="mr-1 inline-flex h-7 items-center gap-1 rounded-md bg-amber px-2.5 text-xs font-bold text-navy shadow-sm hover:bg-amber-hover disabled:opacity-60"
                    >
                      <Megaphone aria-hidden="true" className="size-3.5" />
                      {t('dispatcher.next.call')}
                    </button>
                  )}
                  <ReorderArrows plate={f.plate(visit.plate)} canUp={canUp} canDown={canDown} busy={busy} onMove={(m) => move.mutate({ id: visit.id, move: m })} />
                  <button
                    type="button"
                    aria-expanded={expanded}
                    aria-label={t('dispatcher.queueControl.more', { plate: f.plate(visit.plate) })}
                    title={t('dispatcher.queueControl.more', { plate: f.plate(visit.plate) })}
                    onClick={() => onToggle(visit.id)}
                    className={cn('grid size-7 shrink-0 place-items-center rounded-md text-ink-muted hover:bg-surface-3 hover:text-ink', expanded && 'bg-surface-3 text-ink')}
                  >
                    <MoreHorizontal aria-hidden="true" className="size-4" />
                  </button>
                </>
              )}
            </span>
          </div>
          <button type="button" onClick={() => showVisit(visit.id)} className="flex w-full min-w-0 items-start gap-1 text-left text-xs text-ink-muted">
            <MaterialDot materialId={visit.materialId} className="mt-[0.1875rem]" />
            <span className="min-w-0">
              {[materialName(visit.materialId), state, visit.slotStart !== null && visit.slotEnd !== null ? t('dispatcher.next.window', { window: f.window(visit.slotStart, visit.slotEnd) }) : null]
                .filter(Boolean)
                .join(' · ')}
            </span>
          </button>
        </div>
      </div>
      {expanded && !called && (
        <div className="flex flex-wrap gap-1.5 pb-2 pl-11 pr-2">
          <Button size="sm" variant="accent" icon={<Megaphone aria-hidden="true" />} loading={call.isPending} disabled={busy} onClick={() => call.mutate({ id: visit.id })}>
            {t('dispatcher.queueControl.callNow')}
          </Button>
          <Button size="sm" variant="secondary" icon={<ChevronsUp aria-hidden="true" />} disabled={busy || (pinned && !canUp)} onClick={() => move.mutate({ id: visit.id, move: 'top' })}>
            {t('dispatcher.queueControl.top')}
          </Button>
          {pinned && (
            <Button size="sm" variant="secondary" icon={<Sparkles aria-hidden="true" />} disabled={busy} onClick={() => move.mutate({ id: visit.id, move: 'auto' })}>
              {t('dispatcher.queueControl.unpin')}
            </Button>
          )}
          <Button size="sm" variant="ghost" icon={<PanelRightOpen aria-hidden="true" />} onClick={() => openVisit(visit.id)}>
            {t('dispatcher.queueControl.open')}
          </Button>
        </div>
      )}
    </li>
  );
}

const QueueRow = memo(QueueRowBase);

/** Автовызов на КПП: переключатель и, на паузе, заметная полоса — чтобы пауза не забылась. */
function AutoCallSwitch() {
  const t = useT();
  const { settings } = useBootstrap();
  const pause = useCallsPause();
  const paused = settings.callsPaused;
  return (
    <button
      type="button"
      role="switch"
      aria-checked={!paused}
      disabled={pause.isPending}
      title={paused ? t('dispatcher.queueControl.resume') : t('dispatcher.queueControl.pause')}
      onClick={() => pause.mutate(!paused)}
      className={cn(
        'inline-flex h-7 items-center gap-1.5 rounded-full border px-2.5 text-xs font-semibold transition-colors disabled:opacity-60',
        paused ? 'border-warning/50 bg-warning-soft text-warning-ink' : 'border-line bg-surface text-ink-muted hover:bg-surface-2',
      )}
    >
      <span aria-hidden="true" className={cn('size-2 rounded-full', paused ? 'bg-warning' : 'bg-success')} />
      {t('dispatcher.queueControl.autoCalls')}
      <span className={paused ? 'text-warning-ink' : 'text-success-ink'}>{t(paused ? 'dispatcher.queueControl.autoOff' : 'dispatcher.queueControl.autoOn')}</span>
    </button>
  );
}

function PausedStrip() {
  const t = useT();
  const pause = useCallsPause();
  return (
    <div role="status" className="mx-3 mb-1.5 rounded-lg border border-warning/40 bg-warning-soft px-3 py-2">
      <div className="flex items-center gap-2">
        <PauseCircle aria-hidden="true" className="size-4.5 shrink-0 text-warning-ink" />
        <p className="min-w-0 flex-1 text-sm font-semibold leading-tight text-warning-ink">{t('dispatcher.queueControl.pausedTitle')}</p>
        <button
          type="button"
          disabled={pause.isPending}
          onClick={() => pause.mutate(false)}
          className="inline-flex h-7 shrink-0 items-center gap-1 rounded-md border border-line-strong bg-surface px-2 text-xs font-semibold text-ink hover:bg-surface-2 disabled:opacity-50"
        >
          <Play aria-hidden="true" className="size-3.5" />
          {t('dispatcher.queueControl.resume')}
        </button>
      </div>
      <p className="mt-1 pl-6.5 text-xs leading-snug text-ink-muted">{t('dispatcher.queueControl.pausedHint')}</p>
    </div>
  );
}

function PinnedLine({ count }: { count: number }) {
  const t = useT();
  const reset = useQueueReset();
  return (
    <div className="flex items-center gap-2 px-3.5 pb-1 text-xs text-ink-muted">
      <Pin aria-hidden="true" className="size-3.5 -rotate-45 text-primary" strokeWidth={2.5} />
      <span className="min-w-0 flex-1">{t('dispatcher.queueControl.pinnedCount', { count })}</span>
      <button type="button" disabled={reset.isPending} onClick={() => reset.mutate()} className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 font-semibold text-primary-ink hover:bg-primary-soft disabled:opacity-50">
        <RotateCcw aria-hidden="true" className="size-3.5" />
        {t('dispatcher.queueControl.reset')}
      </button>
    </div>
  );
}

function AtGate({ visits }: { visits: readonly VisitDTO[] }) {
  const t = useT();
  const { showVisit } = useMapFocus();
  if (visits.length === 0) return null;
  return (
    <div className="flex flex-wrap items-center gap-1.5 px-3.5 pb-2">
      <span className="text-xs font-semibold uppercase tracking-wide text-ink-muted">{t('dispatcher.next.atGate')}</span>
      {visits.map((v) => (
        <button key={v.id} type="button" onClick={() => showVisit(v.id)}>
          <PlateBadge plate={v.plate} size="sm" />
        </button>
      ))}
    </div>
  );
}

export function NextSection() {
  const t = useT();
  const now = usePlantNow(30_000);
  const { snapshot } = useDispatcherData();
  const queue = useMemo(() => callOrder(snapshot.visits, now), [snapshot.visits, now]);
  const scales = useScales();
  // У шлагбаума — только те, кто ещё не заехал на весы (статус «на КПП» держится до первого взвешивания).
  const atGate = useMemo(() => {
    const onPlatform = new Set(Object.values(scales).flatMap((s) => (s && s.visitId && s.kg >= ON_PLATFORM_KG ? [s.visitId] : [])));
    return snapshot.visits.filter((v) => v.status === 'at_gate' && !onPlatform.has(v.id));
  }, [snapshot.visits, scales]);
  const { settings } = useBootstrap();
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [showAll, setShowAll] = useState(false);
  const toggle = useCallback((id: string) => setExpandedId((current) => (current === id ? null : id)), []);

  const waitingIds = queue.filter((e) => e.visit.status === 'arrived').map((e) => e.visit.id);
  const firstWaiting = waitingIds[0];
  const lastWaiting = waitingIds[waitingIds.length - 1];
  const anyCalled = queue.some((e) => e.visit.status === 'called');
  const pinnedCount = queue.filter((e) => e.visit.status === 'arrived' && e.visit.queuePinned === true).length;
  const visible = showAll ? queue : queue.slice(0, VISIBLE);

  return (
    <Section icon={ListOrdered} title={t('dispatcher.next.title')} meta={queue.length > 0 && <Badge tone="info">{queue.length}</Badge>}>
      <ScalesNow />
      <AtGate visits={atGate} />
      <div className="flex items-center gap-2 border-t border-line/70 px-3.5 pb-1.5 pt-2">
        <p className="min-w-0 flex-1 truncate text-xs font-semibold uppercase tracking-wide text-ink-muted">{t('dispatcher.next.queue')}</p>
        <AutoCallSwitch />
      </div>
      {settings.callsPaused && <PausedStrip />}
      {pinnedCount > 0 && <PinnedLine count={pinnedCount} />}
      {queue.length === 0 ? (
        <div className="px-3.5 py-2">
          <p className="font-semibold text-ink">{t('dispatcher.next.empty')}</p>
          <p className="text-sm text-ink-muted">{t('dispatcher.next.emptyHint')}</p>
        </div>
      ) : (
        <ul className="pb-1.5">
          {visible.map((entry) => (
            <QueueRow
              key={entry.visit.id}
              entry={entry}
              // Крупное «Вызвать» — первой ждущей, пока к КПП никто не едет (или автовызов на паузе).
              primaryCall={(!anyCalled || settings.callsPaused) && entry.visit.id === firstWaiting}
              canUp={entry.visit.status === 'arrived' && entry.visit.id !== firstWaiting}
              canDown={entry.visit.status === 'arrived' && entry.visit.id !== lastWaiting}
              expanded={expandedId === entry.visit.id}
              onToggle={toggle}
            />
          ))}
          {queue.length > VISIBLE && (
            <li className="px-3.5 pt-1">
              <button type="button" onClick={() => setShowAll((v) => !v)} className="inline-flex items-center gap-1 rounded px-1 py-0.5 text-xs font-semibold text-primary-ink hover:bg-primary-soft">
                {showAll ? <ChevronUp aria-hidden="true" className="size-3.5" /> : <ChevronDown aria-hidden="true" className="size-3.5" />}
                {showAll ? t('dispatcher.queueControl.showLess') : t('dispatcher.queueControl.showAll', { count: queue.length - VISIBLE })}
              </button>
            </li>
          )}
        </ul>
      )}
    </Section>
  );
}
