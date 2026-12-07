/**
 * Шаги рейса — чистый вертикальный список: пройденные с галочкой, текущий выделен, следующие серые.
 * Понятный путь сокращает ощущение ожидания: человек видит, что дело движется.
 */
import type { VisitDTO } from '@tz/shared';
import { Check } from 'lucide-react';
import type { ReactNode } from 'react';
import { useT, type TKey } from '@/lib/i18n';
import { cn } from '@/ui';
import { buildTimeline, type TimelineItem, type TimelineStepId } from '../model/timeline';
import { Panel, PanelHeading } from '../ui';

function stepLabel(id: TimelineStepId, visit: VisitDTO): TKey {
  if (id === 'processing')
    return visit.direction === 'inbound' ? 'driver.timeline.unload' : 'driver.timeline.load';
  return `driver.timeline.${id}`;
}

function StepMark({ state }: { state: TimelineItem['state'] }) {
  if (state === 'done') {
    return (
      <span className="grid size-6 shrink-0 place-items-center rounded-full bg-primary text-[color:var(--d-on-primary)]">
        <Check aria-hidden="true" className="size-4" strokeWidth={3} />
      </span>
    );
  }
  return (
    <span
      className={cn(
        'grid size-6 shrink-0 place-items-center rounded-full border-2 bg-surface',
        state === 'current' ? 'border-primary' : 'border-line-strong',
      )}
    >
      {state === 'current' && <span className="size-2.5 rounded-full bg-primary" />}
    </span>
  );
}

export function StageTimeline({ visit, bare = false }: { visit: VisitDTO; bare?: boolean }) {
  const t = useT();
  const timeline = buildTimeline(visit);
  if (timeline.closed) return null;

  const Frame = bare ? BareSection : Panel;
  return (
    <Frame as="section" aria-label={t('driver.timeline.title')}>
      <PanelHeading title={t('driver.timeline.title')} />
      <ol className="flex flex-col">
        {timeline.items.map((item, index) => {
          const last = index === timeline.items.length - 1;
          const current = item.state === 'current';
          return (
            <li key={item.id} aria-current={current ? 'step' : undefined} className="flex gap-3">
              <div aria-hidden="true" className="flex w-6 flex-col items-center">
                <StepMark state={item.state} />
                {!last && (
                  <span className={cn('w-0.5 flex-1', item.state === 'done' ? 'bg-primary' : 'bg-line')} />
                )}
              </div>
              <div className={cn('flex min-h-10 flex-1 items-start justify-between gap-2', !last && 'pb-2')}>
                <span
                  className={cn(
                    'leading-6',
                    current ? 'font-semibold text-ink' : item.state === 'done' ? 'text-ink' : 'text-ink-subtle',
                  )}
                >
                  {t(stepLabel(item.id, visit))}
                </span>
                {current && (
                  <span
                    className={cn(
                      'd-caption font-semibold leading-6',
                      timeline.held ? 'text-warning-ink' : 'text-primary-ink',
                    )}
                  >
                    {t(timeline.held ? 'driver.timeline.held' : 'driver.timeline.now')}
                  </span>
                )}
              </div>
            </li>
          );
        })}
      </ol>
    </Frame>
  );
}

/** Без карточки — на шторке (она сама белый лист). */
function BareSection({ children, 'aria-label': label }: { as?: 'section'; children: ReactNode; 'aria-label'?: string }) {
  return <section aria-label={label}>{children}</section>;
}
