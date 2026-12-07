/**
 * Очередь на эти весы: кто едет на первое взвешивание (после КПП) и кто на второе (после разгрузки).
 * Поставить другую машину на весы можно, только пока платформа пуста.
 */
import type { ScaleStateDTO, VisitDTO } from '@tz/shared';
import { ArrowRightToLine, ListOrdered, Scale } from 'lucide-react';
import { useBootstrap } from '@/lib/bootstrap';
import { useT } from '@/lib/i18n';
import { Badge, Button, Card, CardHeader, EmptyState, PlateBadge } from '@/ui';
import { canAssign, MIN_LOAD_KG } from './scalePhase';
import type { ScaleActions } from './useScale';
import { nextWeighStep, weighsLoaded } from './weighing';

export interface ScaleQueueProps {
  queue: readonly VisitDTO[];
  state: ScaleStateDTO;
  actions: ScaleActions;
}

function StepLabel({ visit }: { visit: VisitDTO }) {
  const t = useT();
  const step = nextWeighStep(visit);
  const loaded = weighsLoaded(visit.direction, step);
  return (
    <>
      {t(`scale.truck.step.${step}`)}, {t(loaded ? 'scale.truck.loaded' : 'scale.truck.empty')}
    </>
  );
}

export function ScaleQueue({ queue, state, actions }: ScaleQueueProps) {
  const t = useT();
  const { materialName } = useBootstrap();
  const assignable = canAssign(state);
  return (
    <Card as="section" aria-labelledby="scale-queue-title">
      <CardHeader
        icon={<ListOrdered aria-hidden="true" />}
        title={<span id="scale-queue-title">{t('scale.queue.title')}</span>}
        actions={queue.length > 0 ? <Badge tone="info">{queue.length}</Badge> : undefined}
      />
      {queue.length === 0 ? (
        <EmptyState title={t('scale.queue.empty')} description={t('scale.queue.emptyHint')} />
      ) : (
        <ol className="flex flex-col gap-2">
          {queue.map((visit, index) => {
            const current = visit.id === state.visitId;
            return (
              <li key={visit.id} className="flex items-center gap-3 rounded-xl border border-line px-3 py-2">
                <span className="w-6 text-center font-mono font-bold text-ink-subtle">{index + 1}</span>
                <div className="flex min-w-0 flex-1 flex-col gap-1">
                  <PlateBadge plate={visit.plate} size="sm" />
                  <span className="truncate text-sm text-ink-muted">
                    {materialName(visit.materialId)} · <StepLabel visit={visit} />
                  </span>
                </div>
                {current ? (
                  <Badge tone="info" icon={<Scale aria-hidden="true" />}>
                    {t(state.kg >= MIN_LOAD_KG ? 'scale.queue.onPlatform' : 'scale.queue.expected')}
                  </Badge>
                ) : (
                  <Button
                    size="sm"
                    variant="secondary"
                    icon={<ArrowRightToLine aria-hidden="true" />}
                    disabled={!assignable || actions.assign.isPending}
                    loading={actions.assign.isPending && actions.assign.variables === visit.id}
                    onClick={() => actions.assign.mutate(visit.id)}
                  >
                    {t('scale.queue.assign')}
                  </Button>
                )}
              </li>
            );
          })}
        </ol>
      )}
    </Card>
  );
}
