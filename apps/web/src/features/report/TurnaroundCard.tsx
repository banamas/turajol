/**
 * Где машина проводит время: стоянка → КПП → весы → точка разгрузки → разгрузка → выезд.
 * Обычное время этапа (медиана — одна застрявшая машина её не портит) одной полосой: сразу видно узкое место.
 * Этапы идут по порядку, поэтому цвет — одна шкала синего от тёмного к светлому; подписи — всегда словами.
 */
import type { VisitDTO } from '@tz/shared';
import { Route } from 'lucide-react';
import { useT } from '@/lib/i18n';
import { useFormat } from '@/lib/useFormat';
import { Card, CardHeader, EmptyState } from '@/ui';
import { summarizeTurnaround, type TurnaroundStage } from './turnaround';

const STAGE_COLORS: Readonly<Record<TurnaroundStage, string>> = {
  parking: '#9AA8B8',
  gateToScale: '#133D71',
  toPoint: '#1F5FAE',
  processing: '#4F86CF',
  scaleToExit: '#8DB6E8',
};

export function TurnaroundCard({ visits }: { visits: readonly VisitDTO[] }) {
  const t = useT();
  const f = useFormat();
  const summary = summarizeTurnaround(visits);
  const measured = summary.stages.filter(
    (s): s is { stage: TurnaroundStage; medianMin: number } => s.medianMin !== null,
  );
  const total = measured.reduce((sum, s) => sum + s.medianMin, 0);

  return (
    <Card as="section" aria-labelledby="report-turnaround-title" className="print-avoid-break">
      <CardHeader
        icon={<Route aria-hidden="true" />}
        title={<span id="report-turnaround-title">{t('report.turnaround.title')}</span>}
        subtitle={
          summary.onSiteMedianMin !== null
            ? t('report.turnaround.subtitle', {
                minutes: f.minutes(Math.round(summary.onSiteMedianMin)),
                count: summary.trips,
              })
            : undefined
        }
      />
      {total === 0 ? (
        <EmptyState title={t('report.turnaround.empty')} />
      ) : (
        <>
          <div className="flex h-10 w-full gap-0.5 overflow-hidden rounded-lg" aria-hidden="true">
            {measured.map((s) => (
              <span
                key={s.stage}
                className="h-full first:rounded-l-lg last:rounded-r-lg"
                style={{ width: `${(s.medianMin / total) * 100}%`, background: STAGE_COLORS[s.stage] }}
              />
            ))}
          </div>
          <ul className="mt-4 grid gap-2 sm:grid-cols-2 lg:grid-cols-5">
            {summary.stages.map((s) => (
              <li key={s.stage} className="flex items-start gap-2">
                <span
                  aria-hidden="true"
                  className="mt-1 size-3 shrink-0 rounded-sm"
                  style={{ background: STAGE_COLORS[s.stage] }}
                />
                <span className="flex flex-col">
                  <span className="text-sm text-ink-muted">{t(`report.turnaround.stage.${s.stage}`)}</span>
                  <span className="font-mono font-bold text-ink">
                    {s.medianMin !== null ? f.minutes(Math.round(s.medianMin)) : '—'}
                  </span>
                </span>
              </li>
            ))}
          </ul>
        </>
      )}
    </Card>
  );
}
