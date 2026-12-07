/**
 * Последние взвешивания на этих весах: когда, кто, нетто, «против накладной» словами и итог.
 * Строка с завершённым взвешиванием открывает итог и талон.
 */
import type { VisitDTO } from '@tz/shared';
import { History, Printer } from 'lucide-react';
import { useBootstrap } from '@/lib/bootstrap';
import { useT } from '@/lib/i18n';
import { useFormat } from '@/lib/useFormat';
import { Card, CardHeader, cn, EmptyState, IconButton, PlateBadge, StatusPill } from '@/ui';
import { discrepancyKind, lastWeighedAt, VERDICT_META } from './weighing';

export interface RecentWeighingsProps {
  visits: readonly VisitDTO[];
  selectedId: string | null;
  onSelect: (visitId: string) => void;
  onPrint: (visit: VisitDTO) => void;
}

/** «на 220 кг меньше» / «на 40 кг больше» / «совпал» — без знаков «+/−», которые читают наоборот. */
export function VsWaybill({ visit }: { visit: VisitDTO }) {
  const t = useT();
  const f = useFormat();
  const diffKg = visit.weights.diffKg;
  if (diffKg === null) return <span className="text-ink-subtle">—</span>;
  const kind = discrepancyKind(diffKg);
  return (
    <span
      className={cn(visit.weights.verdict !== 'ok' && kind !== 'exact' && 'font-semibold text-danger-ink')}
    >
      {t(`scale.recent.${kind}`, { kg: f.kg(Math.abs(diffKg)) })}
    </span>
  );
}

function Outcome({ visit }: { visit: VisitDTO }) {
  const t = useT();
  if (visit.weights.secondKg === null)
    return <span className="text-sm text-ink-muted">{t('scale.recent.firstOnly')}</span>;
  const verdict = visit.weights.verdict ?? 'none';
  const meta = VERDICT_META[verdict];
  return <StatusPill tone={meta.tone} icon={meta.icon} label={t(`scale.verdict.${verdict}`)} size="sm" />;
}

export function RecentWeighings({ visits, selectedId, onSelect, onPrint }: RecentWeighingsProps) {
  const t = useT();
  const f = useFormat();
  const { materialName } = useBootstrap();
  return (
    <Card as="section" aria-labelledby="scale-recent-title" padding="none">
      <CardHeader
        className="px-4 pt-4 sm:px-5"
        icon={<History aria-hidden="true" />}
        title={<span id="scale-recent-title">{t('scale.recent.title')}</span>}
      />
      {visits.length === 0 ? (
        <EmptyState title={t('scale.recent.empty')} />
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-y border-line bg-surface-2 text-xs uppercase tracking-wide text-ink-muted">
              <tr>
                <th scope="col" className="px-4 py-2 font-semibold">
                  {t('scale.recent.time')}
                </th>
                <th scope="col" className="px-2 py-2 font-semibold">
                  {t('scale.recent.plate')}
                </th>
                <th scope="col" className="px-2 py-2 text-right font-semibold">
                  {t('scale.recent.net')}
                </th>
                <th scope="col" className="px-2 py-2 font-semibold">
                  {t('scale.recent.vsWaybill')}
                </th>
                <th scope="col" className="px-2 py-2 font-semibold">
                  {t('scale.recent.outcome')}
                </th>
                <th scope="col" className="px-2 py-2">
                  <span className="sr-only">{t('scale.recent.actions')}</span>
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {visits.map((visit) => {
                const selected = visit.id === selectedId;
                const complete = visit.weights.secondKg !== null;
                return (
                  <tr
                    key={visit.id}
                    onClick={complete ? () => onSelect(visit.id) : undefined}
                    className={cn(
                      complete && 'cursor-pointer hover:bg-surface-2',
                      selected && 'bg-primary-soft',
                    )}
                  >
                    <td className="px-4 py-2 font-mono">{f.time(lastWeighedAt(visit))}</td>
                    <td className="px-2 py-2">
                      <span className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                        {complete ? (
                          <button
                            type="button"
                            aria-pressed={selected}
                            aria-label={t('scale.recent.show', { plate: f.plate(visit.plate) })}
                            onClick={(event) => {
                              event.stopPropagation();
                              onSelect(visit.id);
                            }}
                            className="rounded-md"
                          >
                            <PlateBadge plate={visit.plate} size="sm" />
                          </button>
                        ) : (
                          <PlateBadge plate={visit.plate} size="sm" />
                        )}
                        <span className="text-ink-muted">{materialName(visit.materialId)}</span>
                      </span>
                    </td>
                    <td className="whitespace-nowrap px-2 py-2 text-right font-mono">
                      {visit.weights.netKg !== null ? f.kg(visit.weights.netKg) : '—'}
                    </td>
                    <td className="whitespace-nowrap px-2 py-2">
                      <VsWaybill visit={visit} />
                    </td>
                    <td className="px-2 py-2">
                      <Outcome visit={visit} />
                    </td>
                    <td className="px-2 py-1 text-right">
                      {complete && (
                        <IconButton
                          size="sm"
                          icon={<Printer aria-hidden="true" />}
                          label={t('scale.recent.printTicket', { plate: f.plate(visit.plate) })}
                          onClick={(event) => {
                            event.stopPropagation();
                            onPrint(visit);
                          }}
                        />
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  );
}
