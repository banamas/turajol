/**
 * Карточка машины на карте — простыми словами: кто, что везёт, где сейчас, что дальше,
 * окно и когда приедет, риск опоздания. Действия рядом: вызвать на КПП, перенести окно,
 * задержать/выпустить, позвонить водителю, следить, подробнее (карточка рейса).
 */
import { canTransition, type VisitDTO, type VisitStatus } from '@tz/shared';
import { CalendarClock, Crosshair, LogOut, Megaphone, PanelRightOpen, Phone, ShieldAlert, ShieldCheck, X } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import type { MapController } from '@/features/map';
import { useBootstrap } from '@/lib/bootstrap';
import { useT } from '@/lib/i18n';
import { useFormat } from '@/lib/useFormat';
import { Badge, Button, buttonClasses, cn, PlateBadge, VisitStatusPill } from '@/ui';
import { MaterialDot } from '../components/MaterialDot';
import { RiskWord, useLateRisk } from '../components/RiskWord';
import { useCallVisit, useReleaseVisit } from '../data/actions';
import { useDispatcherData } from '../data/snapshot';
import { useOpenVisit } from '../data/visitDrawer';
import { HoldDialog, MoveWindowDialog } from '../drawer/VisitDialogs';
import { wasMoved } from '../model/timeline';
import { tripStory } from '../model/tripStory';
import { useTripText } from './tripText';
import { useScales } from './useMapData';

/** Переносить окно можно, пока машина не подъехала к КПП. */
const MOVABLE: readonly VisitStatus[] = ['booked', 'en_route', 'arrived'];

function Line({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid grid-cols-[7rem_minmax(0,1fr)] gap-2 py-1 text-sm">
      <dt className="text-ink-muted">{label}</dt>
      <dd className="min-w-0 font-medium text-ink">{children}</dd>
    </div>
  );
}

export interface TruckCardProps {
  readonly visitId: string;
  readonly controller: MapController;
  readonly following: boolean;
  readonly onFollow: (follow: boolean) => void;
  readonly onClose: () => void;
  /** Ширина и тень: по умолчанию — плавающая карточка 22rem над картой; в нижнем листе — на всю ширину. */
  readonly className?: string;
  /** Сенсорный экран: кнопки 44 px. */
  readonly touch?: boolean;
}

export function TruckCard({ visitId, controller, following, onFollow, onClose, className = 'w-[22rem] shadow-raised', touch = false }: TruckCardProps) {
  const t = useT();
  const { visitById } = useDispatcherData();
  const visit = visitById(visitId);
  if (!visit) return null;
  return (
    <article
      aria-label={t('dispatcher.truck.label', { plate: visit.plate })}
      className={cn('pointer-events-auto flex max-h-full flex-col overflow-hidden rounded-2xl border border-line bg-surface', className)}
    >
      <TruckCardBody visit={visit} controller={controller} following={following} onFollow={onFollow} onClose={onClose} touch={touch} />
    </article>
  );
}

function TruckCardBody({ visit, controller, following, onFollow, onClose, touch = false }: Omit<TruckCardProps, 'visitId' | 'className'> & { visit: VisitDTO }) {
  const t = useT();
  const f = useFormat();
  const { material, materialName, supplierName, settings } = useBootstrap();
  const scales = useScales();
  const describe = useTripText();
  const openVisit = useOpenVisit();
  const risk = useLateRisk(visit.status === 'en_route' ? visit.eta.pLate : null);
  const station = controller.stationOf(visit.id);
  const story = tripStory(visit, station, scales, material(visit.materialId)?.pointId ?? null);
  const text = describe(story);
  const onMap = controller.isOnMap(visit.id);
  const counterparty = visit.supplierName ?? (visit.supplierId ? supplierName(visit.supplierId) : null);
  const slotMs = settings.slotMinutes * 60_000;
  const arrival =
    visit.status === 'en_route' && visit.eta.p10At !== null && visit.eta.p90At !== null
      ? f.window(visit.eta.p10At, visit.eta.p90At)
      : visit.status === 'en_route' && visit.eta.at !== null
        ? f.time(visit.eta.at)
        : null;

  return (
    <>
      <header className="flex shrink-0 items-start gap-2 border-b border-line px-3.5 py-2.5">
        <div className="flex min-w-0 flex-1 flex-col gap-1.5">
          <div className="flex flex-wrap items-center gap-2">
            <PlateBadge plate={visit.plate} size="md" />
            <VisitStatusPill status={visit.status} size="sm" />
          </div>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label={t('common.actions.close')}
          className={cn('grid place-items-center rounded-lg text-ink-muted hover:bg-surface-2 hover:text-ink', touch ? 'size-11' : 'size-8')}
        >
          <X aria-hidden="true" className="size-4.5" />
        </button>
      </header>
      {/* Место под полосу прокрутки занято заранее: иначе она сужает строки, они переносятся
          и сами же её вызывают — лишняя прокрутка и обрезанная последняя строка. */}
      <dl className="min-h-0 overflow-y-auto px-3.5 py-2 [scrollbar-gutter:stable]">
        <Line label={t('dispatcher.truck.where')}>
          <span className="font-semibold">{text.where}</span>
          {text.whereNote && <span className="block text-xs font-normal text-ink-muted">{text.whereNote}</span>}
        </Line>
        {text.next && <Line label={t('dispatcher.truck.next')}>{text.next}</Line>}
        <Line label={t('dispatcher.truck.cargo')}>
          <span className="inline-flex items-center gap-1.5">
            <MaterialDot materialId={visit.materialId} />
            {materialName(visit.materialId)}
          </span>
          {counterparty && <span className="block text-xs font-normal text-ink-muted">{counterparty}</span>}
          {visit.declaredNetKg !== null && (
            <span className="block text-xs font-normal text-ink-muted">{t('dispatcher.truck.declared', { tonnes: f.kgAsTonnes(visit.declaredNetKg, 1) })}</span>
          )}
        </Line>
        <Line label={t('dispatcher.truck.who')}>
          {visit.driverName}
          {visit.driverReliable && (
            <Badge tone="success" icon={<ShieldCheck aria-hidden="true" />} className="ml-1.5 align-middle">
              {t('dispatcher.truck.reliable')}
            </Badge>
          )}
        </Line>
        <Line label={t('dispatcher.truck.window')}>
          {visit.slotStart !== null && visit.slotEnd !== null ? (
            <>
              <span className="font-mono">{f.window(visit.slotStart, visit.slotEnd)}</span>
              {wasMoved(visit) && visit.originalSlotStart !== null && (
                <span className="ml-1.5 text-xs font-normal text-ink-muted">
                  {t('dispatcher.truck.movedFrom', { window: f.window(visit.originalSlotStart, visit.originalSlotStart + slotMs) })}
                </span>
              )}
            </>
          ) : (
            <span className="text-ink-muted">{t('dispatcher.truck.noWindow')}</span>
          )}
        </Line>
        {arrival && (
          <Line label={t('dispatcher.truck.arrives')}>
            <span className="font-mono">{arrival}</span>
          </Line>
        )}
        {risk && (
          <Line label={t('dispatcher.truck.risk')}>
            <RiskWord level={risk} short />
          </Line>
        )}
        {!onMap && <p className="pt-1 text-xs text-ink-muted">{t('dispatcher.truck.notOnMap')}</p>}
      </dl>
      <TruckActions visit={visit} onMap={onMap} following={following} onFollow={onFollow} onDetails={() => openVisit(visit.id)} size={touch ? 'md' : 'sm'} />
    </>
  );
}

function TruckActions({
  visit,
  onMap,
  following,
  onFollow,
  onDetails,
  size,
}: {
  visit: VisitDTO;
  onMap: boolean;
  following: boolean;
  onFollow: (follow: boolean) => void;
  onDetails: () => void;
  size: 'sm' | 'md';
}) {
  const t = useT();
  const call = useCallVisit();
  const release = useReleaseVisit();
  const [dialog, setDialog] = useState<'move' | 'hold' | null>(null);
  const busy = call.isPending || release.isPending;
  const canCall = canTransition(visit.status, 'called');
  const canMove = MOVABLE.includes(visit.status);
  const canHold = canTransition(visit.status, 'hold');
  const canRelease = visit.status === 'hold';

  return (
    <footer className="flex shrink-0 flex-wrap gap-1.5 border-t border-line bg-surface-2/60 px-3.5 py-2.5">
      {canCall && (
        <Button size={size} variant="accent" icon={<Megaphone aria-hidden="true" />} loading={call.isPending} disabled={busy} onClick={() => call.mutate({ id: visit.id })}>
          {t('dispatcher.drawer.actions.call')}
        </Button>
      )}
      {canRelease && (
        <Button size={size} variant="success" icon={<LogOut aria-hidden="true" />} loading={release.isPending} disabled={busy} onClick={() => release.mutate({ id: visit.id })}>
          {t('dispatcher.drawer.actions.release')}
        </Button>
      )}
      {canMove && (
        <Button size={size} variant="secondary" icon={<CalendarClock aria-hidden="true" />} disabled={busy} onClick={() => setDialog('move')}>
          {t('dispatcher.drawer.actions.move')}
        </Button>
      )}
      {canHold && (
        <Button size={size} variant="secondary" icon={<ShieldAlert aria-hidden="true" />} disabled={busy} onClick={() => setDialog('hold')}>
          {t('dispatcher.drawer.actions.hold')}
        </Button>
      )}
      <a href={`tel:${visit.driverPhone}`} className={buttonClasses({ variant: 'secondary', size })}>
        <Phone aria-hidden="true" />
        {t('dispatcher.truck.callDriver')}
      </a>
      {onMap && (
        <Button
          size={size}
          variant={following ? 'primary' : 'ghost'}
          aria-pressed={following}
          icon={<Crosshair aria-hidden="true" />}
          onClick={() => onFollow(!following)}
        >
          {t(following ? 'dispatcher.truck.unfollow' : 'dispatcher.truck.follow')}
        </Button>
      )}
      <Button size={size} variant="ghost" icon={<PanelRightOpen aria-hidden="true" />} onClick={onDetails} className="ml-auto">
        {t('dispatcher.truck.details')}
      </Button>
      <MoveWindowDialog visit={visit} open={dialog === 'move'} onClose={() => setDialog(null)} />
      <HoldDialog visit={visit} open={dialog === 'hold'} onClose={() => setDialog(null)} />
    </footer>
  );
}
