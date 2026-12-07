/** Рейсы периода: фильтр, поиск по номеру машины / рейса / поставщику, сортировка по столбцам. */
import type { VisitDTO } from '@tz/shared';
import { ArrowDown, ArrowUp, ArrowUpDown, ListChecks, Search } from 'lucide-react';
import { useMemo, useState } from 'react';
import { useBootstrap } from '@/lib/bootstrap';
import { useT, type TKey } from '@/lib/i18n';
import { useFormat } from '@/lib/useFormat';
import {
  Badge,
  Card,
  cn,
  CardHeader,
  EmptyState,
  PlateBadge,
  Segmented,
  StatusPill,
  TextField,
  VisitStatusPill,
} from '@/ui';
import { VsWaybill } from '../scale/RecentWeighings';
import { VERDICT_META } from '../scale/weighing';
import {
  countByFilter,
  onSiteMinutes,
  selectVisits,
  VISIT_FILTERS,
  type VisitFilter,
  type VisitSort,
  type VisitSortKey,
} from './visitSelection';

interface Column {
  key: VisitSortKey | null;
  label: TKey;
  align?: 'right';
}

const COLUMNS: readonly Column[] = [
  { key: 'number', label: 'report.visits.number' },
  { key: 'plate', label: 'report.visits.plate' },
  { key: null, label: 'report.visits.cargo' },
  { key: 'slot', label: 'report.visits.window' },
  { key: 'gateIn', label: 'report.visits.gateIn' },
  { key: 'onSite', label: 'report.visits.onSite', align: 'right' },
  { key: 'net', label: 'report.visits.net', align: 'right' },
  { key: 'diff', label: 'report.visits.diff' },
  { key: null, label: 'report.visits.verdict' },
  { key: null, label: 'report.visits.status' },
];

function SortHeader({
  column,
  sort,
  onSort,
}: {
  column: Column;
  sort: VisitSort;
  onSort: (key: VisitSortKey) => void;
}) {
  const t = useT();
  const label = t(column.label);
  const alignClass = column.align === 'right' ? 'text-right' : 'text-left';
  if (!column.key) {
    return (
      <th scope="col" className={cn('px-2 py-2 font-semibold', alignClass)}>
        {label}
      </th>
    );
  }
  const active = sort.key === column.key;
  const Icon = !active ? ArrowUpDown : sort.direction === 'asc' ? ArrowUp : ArrowDown;
  const key = column.key;
  return (
    <th
      scope="col"
      aria-sort={active ? (sort.direction === 'asc' ? 'ascending' : 'descending') : 'none'}
      className={cn('px-2 py-2', alignClass)}
    >
      <button
        type="button"
        onClick={() => onSort(key)}
        className="inline-flex items-center gap-1 font-semibold uppercase hover:text-ink"
      >
        {label}
        <Icon aria-hidden="true" className="size-3.5" />
      </button>
    </th>
  );
}

function VisitRow({ visit }: { visit: VisitDTO }) {
  const t = useT();
  const f = useFormat();
  const { materialName } = useBootstrap();
  const minutes = onSiteMinutes(visit);
  const verdict = visit.weights.verdict;
  return (
    <tr>
      <td className="px-2 py-2 font-mono">{visit.number}</td>
      <td className="px-2 py-2">
        <PlateBadge plate={visit.plate} size="sm" />
      </td>
      <td className="px-2 py-2">
        <span className="flex flex-col">
          <span>{materialName(visit.materialId)}</span>
          <span className="text-xs text-ink-muted">{visit.supplierName ?? '—'}</span>
        </span>
      </td>
      <td className="px-2 py-2 font-mono">
        {visit.slotStart !== null && visit.slotEnd !== null ? (
          f.window(visit.slotStart, visit.slotEnd)
        ) : (
          <Badge>{t('report.visits.walkIn')}</Badge>
        )}
      </td>
      <td className="px-2 py-2 font-mono">
        {visit.times.gateInAt !== null ? f.time(visit.times.gateInAt) : '—'}
      </td>
      <td className="px-2 py-2 text-right font-mono">{minutes !== null ? f.minutes(minutes) : '—'}</td>
      <td className="px-2 py-2 text-right font-mono">
        {visit.weights.netKg !== null ? f.kg(visit.weights.netKg) : '—'}
      </td>
      <td className="whitespace-nowrap px-2 py-2">
        <VsWaybill visit={visit} />
      </td>
      <td className="px-2 py-2">
        {verdict && (
          <StatusPill
            tone={VERDICT_META[verdict].tone}
            icon={VERDICT_META[verdict].icon}
            label={t(`scale.verdict.${verdict}`)}
            size="sm"
          />
        )}
      </td>
      <td className="px-2 py-2">
        <VisitStatusPill status={visit.status} />
      </td>
    </tr>
  );
}

export function VisitsTable({ visits }: { visits: readonly VisitDTO[] }) {
  const t = useT();
  const [filter, setFilter] = useState<VisitFilter>('all');
  const [search, setSearch] = useState('');
  const [sort, setSort] = useState<VisitSort>({ key: 'gateIn', direction: 'asc' });
  const counts = useMemo(() => countByFilter(visits), [visits]);
  const rows = useMemo(() => selectVisits(visits, filter, search, sort), [visits, filter, search, sort]);

  const toggleSort = (key: VisitSortKey) =>
    setSort((current) => ({
      key,
      direction: current.key === key && current.direction === 'asc' ? 'desc' : 'asc',
    }));

  return (
    <Card as="section" aria-labelledby="report-visits-title" padding="none">
      <CardHeader
        className="px-4 pt-4 sm:px-5"
        icon={<ListChecks aria-hidden="true" />}
        title={<span id="report-visits-title">{t('report.visits.title')}</span>}
        subtitle={t('report.visits.shown', { shown: rows.length, total: visits.length })}
      />
      <div className="no-print flex flex-wrap items-end gap-3 px-4 pb-3 sm:px-5">
        <Segmented
          label={t('report.visits.filterLabel')}
          value={filter}
          onChange={setFilter}
          size="sm"
          options={VISIT_FILTERS.map((value) => ({
            value,
            label: `${t(`report.visits.filter.${value}`)} · ${counts[value]}`,
          }))}
        />
        <TextField
          label={t('report.visits.search')}
          hideLabel
          placeholder={t('report.visits.search')}
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          leading={<Search />}
          className="w-80"
        />
      </div>
      {rows.length === 0 ? (
        <EmptyState title={t('report.visits.empty')} />
      ) : (
        <div className="overflow-x-auto print:overflow-visible">
          <table className="w-full text-sm print:text-xs">
            <thead className="border-y border-line bg-surface-2 text-xs uppercase tracking-wide text-ink-muted">
              <tr>
                {COLUMNS.map((column) => (
                  <SortHeader key={column.label} column={column} sort={sort} onSort={toggleSort} />
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {rows.map((visit) => (
                <VisitRow key={visit.id} visit={visit} />
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  );
}
