/**
 * Карточка рейса (боковая панель справа): всё о машине в одном месте и действия диспетчера.
 * Визит берём из снимка (он живой — его патчат события), а журнал и камеру — из GET /api/visits/:id.
 * Решения ИИ — из обоих источников: в снимке свежие статусы, в карточке — полная история рейса.
 */
import { canTransition, endpoints, type VisitDTO, type VisitStatus } from '@tz/shared';
import { Ban, CalendarClock, ChevronsUp, LogOut, Megaphone, SearchX, ShieldAlert, Undo2 } from 'lucide-react';
import { useMemo, useState } from 'react';
import { useT } from '@/lib/i18n';
import { useApiQuery } from '@/lib/query';
import { qk } from '@/lib/queryKeys';
import { useFormat } from '@/lib/useFormat';
import { Badge, Button, EmptyState, PlateBadge, Sheet, Spinner, VisitStatusPill } from '@/ui';
import { useCallVisit, useQueueMove, useRecallVisit, useReleaseVisit } from '../data/actions';
import { useDispatcherData } from '../data/snapshot';
import { useCloseVisit, useOpenedVisitId } from '../data/visitDrawer';
import { visitDecisions } from '../model/decisions';
import { CancelDialog, HoldDialog, MoveWindowDialog } from './VisitDialogs';
import {
  CargoSection,
  DriverSection,
  PlateReadsSection,
  PredictionSection,
  TimelineSection,
  VisitDecisionsSection,
  WeightsSection,
  WindowSection,
} from './VisitSections';

type DialogKind = 'move' | 'hold' | 'cancel';

/** Переносить можно, пока машина не подъехала к КПП. */
const MOVABLE: readonly VisitStatus[] = ['booked', 'en_route', 'arrived'];

interface ActionSet {
  readonly call: boolean;
  /** Отозвать вызов — машина едет к КПП, но её надо вернуть на стоянку. */
  readonly recall: boolean;
  /** Поставить первой в очередь на въезд — машина ждёт на стоянке. */
  readonly prioritize: boolean;
  readonly move: boolean;
  readonly hold: boolean;
  readonly release: boolean;
  readonly cancel: boolean;
}

/** Какие действия доступны — по таблице переходов визита (visit-flow), общей с сервером. */
function actionsFor(status: VisitStatus): ActionSet {
  return {
    call: canTransition(status, 'called'),
    recall: status === 'called',
    prioritize: status === 'arrived',
    move: MOVABLE.includes(status),
    hold: canTransition(status, 'hold'),
    release: status === 'hold',
    cancel: canTransition(status, 'cancelled'),
  };
}

function VisitActions({ visit, actions }: { visit: VisitDTO; actions: ActionSet }) {
  const t = useT();
  const call = useCallVisit();
  const release = useReleaseVisit();
  const recall = useRecallVisit();
  const queueMove = useQueueMove();
  const [dialog, setDialog] = useState<DialogKind | null>(null);
  const closeDialog = () => setDialog(null);
  const busy = call.isPending || release.isPending || recall.isPending || queueMove.isPending;
  const { call: canCall, move: canMove, hold: canHold, release: canRelease, cancel: canCancel } = actions;
  const canPrioritize = actions.prioritize && !(visit.queuePinned === true && visit.queuePosition === 1);

  return (
    <>
      {canCall && (
        <Button variant="accent" icon={<Megaphone aria-hidden="true" />} loading={call.isPending} disabled={busy} onClick={() => call.mutate({ id: visit.id })}>
          {t('dispatcher.drawer.actions.call')}
        </Button>
      )}
      {canPrioritize && (
        <Button
          variant="secondary"
          icon={<ChevronsUp aria-hidden="true" />}
          loading={queueMove.isPending}
          disabled={busy}
          onClick={() => queueMove.mutate({ id: visit.id, move: 'top' })}
        >
          {t('dispatcher.drawer.actions.top')}
        </Button>
      )}
      {actions.recall && (
        <Button variant="secondary" icon={<Undo2 aria-hidden="true" />} loading={recall.isPending} disabled={busy} onClick={() => recall.mutate({ id: visit.id })}>
          {t('dispatcher.drawer.actions.recall')}
        </Button>
      )}
      {canRelease && (
        <Button variant="success" icon={<LogOut aria-hidden="true" />} loading={release.isPending} disabled={busy} onClick={() => release.mutate({ id: visit.id })}>
          {t('dispatcher.drawer.actions.release')}
        </Button>
      )}
      {canMove && (
        <Button variant="secondary" icon={<CalendarClock aria-hidden="true" />} disabled={busy} onClick={() => setDialog('move')}>
          {t('dispatcher.drawer.actions.move')}
        </Button>
      )}
      {canHold && (
        <Button variant="secondary" icon={<ShieldAlert aria-hidden="true" />} disabled={busy} onClick={() => setDialog('hold')}>
          {t('dispatcher.drawer.actions.hold')}
        </Button>
      )}
      {canCancel && (
        <Button variant="ghost" className="text-danger-ink" icon={<Ban aria-hidden="true" />} disabled={busy} onClick={() => setDialog('cancel')}>
          {t('dispatcher.drawer.actions.cancel')}
        </Button>
      )}
      <MoveWindowDialog visit={visit} open={dialog === 'move'} onClose={closeDialog} />
      <HoldDialog visit={visit} open={dialog === 'hold'} onClose={closeDialog} />
      <CancelDialog visit={visit} open={dialog === 'cancel'} onClose={closeDialog} />
    </>
  );
}

function VisitHeader({ visit }: { visit: VisitDTO }) {
  const t = useT();
  return (
    <div className="flex flex-wrap items-center gap-2 pb-3">
      <PlateBadge plate={visit.plate} size="lg" />
      <VisitStatusPill status={visit.status} size="md" />
      <Badge tone={visit.direction === 'inbound' ? 'info' : 'brand'}>{t(`dispatcher.drawer.direction.${visit.direction}`)}</Badge>
    </div>
  );
}

function VisitDrawerSheet({ visitId, onClose }: { visitId: string; onClose: () => void }) {
  const t = useT();
  const f = useFormat();
  const { snapshot, visitById } = useDispatcherData();
  const detail = useApiQuery(qk.visit(visitId), (api, signal) => api(endpoints.visitDetail, { params: { id: visitId }, signal }));
  // Снимок свежее всего (его патчат события); детали — запасной источник для рейсов не из сегодняшнего снимка.
  const visit = visitById(visitId) ?? detail.data?.visit;
  const decisions = useMemo(
    () => visitDecisions(visitId, detail.data?.decisions, snapshot.decisions),
    [visitId, detail.data?.decisions, snapshot.decisions],
  );

  if (!visit) {
    return (
      <Sheet open side="right" onClose={onClose} title={detail.isPending ? t('dispatcher.drawer.loading') : t('dispatcher.drawer.notFound')}>
        {detail.isPending ? (
          <div className="grid place-items-center py-16">
            <Spinner size="lg" label={t('dispatcher.drawer.loading')} />
          </div>
        ) : (
          <EmptyState icon={SearchX} title={t('dispatcher.drawer.notFound')} description={t('dispatcher.drawer.notFoundBody')} />
        )}
      </Sheet>
    );
  }

  const actions = actionsFor(visit.status);
  const anyAction = Object.values(actions).some(Boolean);

  return (
    <Sheet
      open
      side="right"
      onClose={onClose}
      title={t('dispatcher.drawer.title', { number: visit.number })}
      description={`${f.plate(visit.plate)} · ${visit.driverName}`}
      footer={anyAction ? <VisitActions visit={visit} actions={actions} /> : undefined}
    >
      <VisitHeader visit={visit} />
      <DriverSection visit={visit} />
      <CargoSection visit={visit} />
      <WindowSection visit={visit} />
      <PredictionSection visit={visit} />
      <WeightsSection visit={visit} />
      <TimelineSection events={detail.data?.events} />
      <PlateReadsSection reads={detail.data?.plateReads} />
      <VisitDecisionsSection decisions={decisions} visitStatus={visit.status} />
    </Sheet>
  );
}

/** Монтируется один раз на экране; открывается ссылкой ?visit=<id> или из любой панели. */
export function VisitDrawer() {
  const visitId = useOpenedVisitId();
  const close = useCloseVisit();
  if (!visitId) return null;
  return <VisitDrawerSheet key={visitId} visitId={visitId} onClose={close} />;
}
