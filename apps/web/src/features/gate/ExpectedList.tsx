/**
 * Кого ждём на КПП: едут к КПП по вызову — первыми, затем стоянка по очереди, затем те, кто приедет
 * в ближайший час. Остальных записанных на день охраннику знать не нужно — только сколько их и когда первая.
 * Метка «Без записи» — только у исключений: записанных по умолчанию не помечаем.
 */
import { normalizePlate, type VisitDTO } from '@tz/shared';
import { LogIn, Megaphone, Navigation, SquareParking, type LucideIcon } from 'lucide-react';
import { useBootstrap } from '@/lib/bootstrap';
import { useT, type TKey } from '@/lib/i18n';
import { useFormat } from '@/lib/useFormat';
import { Badge, Card, CardHeader, cn, EmptyState, IconButton, PlateBadge } from '@/ui';
import type { ExpectedGroup, ExpectedView } from './gateAnswer';
import { isBooked } from './readMeta';

const GROUPS: ReadonlyArray<{ id: ExpectedGroup; title: TKey; icon: LucideIcon }> = [
  { id: 'called', title: 'gate.expected.called', icon: Megaphone },
  { id: 'arrived', title: 'gate.expected.arrived', icon: SquareParking },
  { id: 'soon', title: 'gate.expected.soon', icon: Navigation },
];

interface ExpectedRowProps {
  visit: VisitDTO;
  now: number;
  onAdmit: (plate: string) => void;
  admitting: boolean;
}

function ExpectedRow({ visit, now, onAdmit, admitting }: ExpectedRowProps) {
  const t = useT();
  const f = useFormat();
  const { materialName } = useBootstrap();
  const details = [
    materialName(visit.materialId),
    visit.status === 'called' && visit.times.calledAt !== null
      ? t('gate.expected.calledAgo', { ago: f.relative(visit.times.calledAt, now) })
      : null,
    visit.status === 'arrived' && visit.queuePosition !== null
      ? t('gate.expected.queue', { position: visit.queuePosition })
      : null,
    visit.status !== 'called' && visit.slotStart !== null && visit.slotEnd !== null
      ? t('gate.expected.window', { window: f.window(visit.slotStart, visit.slotEnd) })
      : null,
  ].filter((part): part is string => Boolean(part));

  return (
    <li
      className={cn(
        'flex items-center gap-3 rounded-xl border px-3 py-2',
        visit.status === 'called' ? 'border-amber bg-amber-soft' : 'border-line bg-surface',
      )}
    >
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <div className="flex flex-wrap items-center gap-2">
          <PlateBadge plate={visit.plate} size="md" />
          {!isBooked(visit) && <Badge>{t('gate.expected.walkIn')}</Badge>}
        </div>
        <p className="truncate text-sm text-ink-muted">{details.join(' · ')}</p>
      </div>
      <IconButton
        icon={<LogIn aria-hidden="true" />}
        label={t('gate.expected.admit', { plate: f.plate(visit.plate) })}
        variant="secondary"
        disabled={admitting}
        onClick={() => onAdmit(normalizePlate(visit.plate))}
      />
    </li>
  );
}

export interface ExpectedListProps {
  view: ExpectedView;
  now: number;
  /** «Отметить въезд» — как ручной ввод номера (сервер решает так же, как по камере). */
  onAdmit: (plate: string) => void;
  admitting: boolean;
}

export function ExpectedList({ view, now, onAdmit, admitting }: ExpectedListProps) {
  const t = useT();
  const f = useFormat();
  const shown = view.called.length + view.arrived.length + view.soon.length;
  return (
    <Card as="section" aria-labelledby="gate-expected-title" className="flex min-h-0 flex-col">
      <CardHeader title={<span id="gate-expected-title">{t('gate.expected.title')}</span>} />
      {shown === 0 ? (
        <EmptyState
          title={t('gate.expected.empty')}
          description={
            view.nextLaterAt !== null
              ? t('gate.expected.emptyNext', { time: f.time(view.nextLaterAt) })
              : t('gate.expected.emptyDay')
          }
        />
      ) : (
        <div className="flex min-h-0 flex-col gap-4 overflow-y-auto pr-1">
          {GROUPS.filter((group) => view[group.id].length > 0).map((group) => (
            <section key={group.id} aria-label={t(group.title)}>
              <h3 className="mb-2 flex items-center gap-2 text-sm font-bold text-ink-muted">
                <group.icon aria-hidden="true" className="size-4" />
                {t(group.title)}
                <span className="font-mono text-ink-subtle">{view[group.id].length}</span>
              </h3>
              <ul className="flex flex-col gap-2">
                {view[group.id].map((visit) => (
                  <ExpectedRow
                    key={visit.id}
                    visit={visit}
                    now={now}
                    onAdmit={onAdmit}
                    admitting={admitting}
                  />
                ))}
              </ul>
            </section>
          ))}
          {view.laterCount > 0 && view.nextLaterAt !== null && (
            <p className="text-sm text-ink-muted">
              {t('gate.expected.later', { count: view.laterCount, time: f.time(view.nextLaterAt) })}
            </p>
          )}
        </div>
      )}
    </Card>
  );
}
