/**
 * Живая обстановка на пульте: короткая строка счётчиков завода (жив ли демо-мир) и машины живых участников —
 * им можно «довезти до завода» и перевести часы к их окну, чтобы не ждать на сцене.
 */
import { ACTIVE_STATUSES, endpoints, MINUTE, type DashboardSnapshot, type VisitDTO } from '@tz/shared';
import {
  Activity,
  Bell,
  FastForward,
  MapPinned,
  Navigation,
  SquareParking,
  Truck,
  UserRound,
} from 'lucide-react';
import type { ReactNode } from 'react';
import { useBootstrap } from '@/lib/bootstrap';
import { useT } from '@/lib/i18n';
import { useApiQuery } from '@/lib/query';
import { qk } from '@/lib/queryKeys';
import { usePlantNow } from '@/lib/store';
import { useFormat } from '@/lib/useFormat';
import { Button, Card, CardHeader, EmptyState, PlateBadge, Skeleton, VisitStatusPill } from '@/ui';
import type { DemoActions } from './useDemoActions';

/** К окну машины переводим часы с запасом: машина успеет «доехать», а ИИ — вызвать её. */
const JUMP_BEFORE_WINDOW_MS = 10 * MINUTE;
const ARRIVABLE: readonly VisitDTO['status'][] = ['booked', 'en_route'];

export function useSnapshot() {
  return useApiQuery(qk.snapshot, (api, signal) => api(endpoints.snapshot, { signal }));
}

function Counter({ icon, label, value }: { icon: ReactNode; label: string; value: number }) {
  return (
    <div className="flex flex-col items-center gap-1 rounded-xl bg-surface-2 px-2 py-2 text-center">
      <span className="flex items-center gap-1.5">
        <span aria-hidden="true" className="text-ink-muted [&_svg]:size-4">
          {icon}
        </span>
        <span className="font-mono text-xl font-bold leading-none text-ink">{value}</span>
      </span>
      <span className="text-xs leading-tight text-ink-muted">{label}</span>
    </div>
  );
}

export function CountersCard({ snapshot }: { snapshot: DashboardSnapshot | undefined }) {
  const t = useT();
  return (
    <Card as="section" aria-labelledby="demo-counters-title" padding="sm">
      <h3 id="demo-counters-title" className="mb-2 flex items-center gap-2 text-sm font-bold text-ink-muted">
        <Activity aria-hidden="true" className="size-4" />
        {t('demo.counters.title')}
      </h3>
      {snapshot ? (
        <div className="grid grid-cols-4 gap-2">
          <Counter icon={<Navigation />} label={t('demo.counters.enRoute')} value={snapshot.kpi.enRoute} />
          <Counter icon={<SquareParking />} label={t('demo.counters.waiting')} value={snapshot.kpi.waiting} />
          <Counter icon={<Truck />} label={t('demo.counters.onSite')} value={snapshot.kpi.onSite} />
          <Counter
            icon={<Bell />}
            label={t('demo.counters.alerts')}
            value={snapshot.alerts.filter((a) => a.status === 'open').length}
          />
        </div>
      ) : (
        <Skeleton className="h-16 w-full" />
      )}
    </Card>
  );
}

function LiveVisitRow({ visit, actions, now }: { visit: VisitDTO; actions: DemoActions; now: number }) {
  const t = useT();
  const f = useFormat();
  const { materialName } = useBootstrap();
  const canArrive = ARRIVABLE.includes(visit.status);
  const jumpTo = visit.slotStart !== null ? visit.slotStart - JUMP_BEFORE_WINDOW_MS : null;
  const canJump = jumpTo !== null && jumpTo > now;
  return (
    <li className="flex flex-col gap-2 rounded-xl border border-line p-3">
      <div className="flex flex-wrap items-center gap-2">
        <PlateBadge plate={visit.plate} size="md" />
        <VisitStatusPill status={visit.status} />
        <span className="text-sm text-ink-muted">
          {[
            visit.driverName,
            materialName(visit.materialId),
            visit.slotStart !== null && visit.slotEnd !== null
              ? f.window(visit.slotStart, visit.slotEnd)
              : null,
          ]
            .filter(Boolean)
            .join(' · ')}
        </span>
      </div>
      <div className="flex flex-wrap gap-2">
        {canArrive && (
          <Button
            size="sm"
            icon={<MapPinned aria-hidden="true" />}
            loading={actions.arrive.isPending && actions.arrive.variables === visit.id}
            disabled={actions.arrive.isPending}
            onClick={() => actions.arrive.mutate(visit.id)}
          >
            {t('demo.live.arrive')}
          </Button>
        )}
        {canJump && jumpTo !== null && (
          <Button
            size="sm"
            variant="secondary"
            icon={<FastForward aria-hidden="true" />}
            disabled={actions.clock.isPending}
            onClick={() => actions.clock.mutate({ jumpToMs: jumpTo })}
          >
            {t('demo.live.jump', { time: f.time(jumpTo) })}
          </Button>
        )}
      </div>
    </li>
  );
}

export function LiveVisitsCard({
  snapshot,
  actions,
}: {
  snapshot: DashboardSnapshot | undefined;
  actions: DemoActions;
}) {
  const t = useT();
  const now = usePlantNow(5_000);
  const live = (snapshot?.visits ?? [])
    .filter((visit) => !visit.simulated && ACTIVE_STATUSES.includes(visit.status))
    .sort((a, b) => (a.slotStart ?? 0) - (b.slotStart ?? 0));
  return (
    <Card as="section" aria-labelledby="demo-live-title">
      <CardHeader
        icon={<UserRound aria-hidden="true" />}
        title={<span id="demo-live-title">{t('demo.live.title')}</span>}
        subtitle={t('demo.live.subtitle')}
      />
      {!snapshot ? (
        <Skeleton className="h-24 w-full" />
      ) : live.length === 0 ? (
        <EmptyState title={t('demo.live.empty')} description={t('demo.live.emptyHint')} />
      ) : (
        <ul className="flex flex-col gap-2">
          {live.map((visit) => (
            <LiveVisitRow key={visit.id} visit={visit} actions={actions} now={now} />
          ))}
        </ul>
      )}
    </Card>
  );
}
