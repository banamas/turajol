/**
 * Таблица рейсов отчёта: фильтр и сортировка — чистые функции, чтобы их можно было проверить тестами.
 */
import { normalizePlate, ON_SITE_STATUSES, type VisitDTO } from '@tz/shared';

export const VISIT_FILTERS = ['all', 'completed', 'onSite', 'discrepancy', 'walkIn'] as const;
export type VisitFilter = (typeof VISIT_FILTERS)[number];

export const VISIT_SORT_KEYS = ['number', 'plate', 'slot', 'gateIn', 'onSite', 'net', 'diff'] as const;
export type VisitSortKey = (typeof VISIT_SORT_KEYS)[number];

export interface VisitSort {
  key: VisitSortKey;
  direction: 'asc' | 'desc';
}

const FILTERS: Readonly<Record<VisitFilter, (visit: VisitDTO) => boolean>> = {
  all: () => true,
  completed: (visit) => visit.status === 'completed',
  onSite: (visit) => ON_SITE_STATUSES.includes(visit.status),
  discrepancy: (visit) => visit.weights.verdict === 'warning' || visit.weights.verdict === 'critical',
  walkIn: (visit) => visit.channel === 'walk_in',
};

/** Минуты на территории; для машин, которые ещё на заводе, — null. */
export function onSiteMinutes(visit: VisitDTO): number | null {
  const { gateInAt, gateOutAt } = visit.times;
  return gateInAt !== null && gateOutAt !== null ? (gateOutAt - gateInAt) / 60_000 : null;
}

const SORT_VALUE: Readonly<Record<VisitSortKey, (visit: VisitDTO) => number | string | null>> = {
  number: (visit) => visit.number,
  plate: (visit) => normalizePlate(visit.plate),
  slot: (visit) => visit.slotStart,
  gateIn: (visit) => visit.times.gateInAt,
  onSite: onSiteMinutes,
  net: (visit) => visit.weights.netKg,
  diff: (visit) => (visit.weights.diffKg === null ? null : Math.abs(visit.weights.diffKg)),
};

function matchesSearch(visit: VisitDTO, query: string): boolean {
  if (!query) return true;
  const needle = query.toLowerCase();
  const plateNeedle = normalizePlate(query);
  return (
    (plateNeedle !== '' && normalizePlate(visit.plate).includes(plateNeedle)) ||
    visit.number.toLowerCase().includes(needle) ||
    (visit.supplierName?.toLowerCase().includes(needle) ?? false) ||
    visit.driverName.toLowerCase().includes(needle)
  );
}

/** Пустые значения — всегда в конце, при любом направлении сортировки. */
function compare(a: number | string | null, b: number | string | null, direction: 1 | -1): number {
  if (a === null && b === null) return 0;
  if (a === null) return 1;
  if (b === null) return -1;
  if (typeof a === 'number' && typeof b === 'number') return (a - b) * direction;
  return String(a).localeCompare(String(b), 'ru', { numeric: true }) * direction;
}

export function selectVisits(
  visits: readonly VisitDTO[],
  filter: VisitFilter,
  search: string,
  sort: VisitSort,
): VisitDTO[] {
  const value = SORT_VALUE[sort.key];
  const direction = sort.direction === 'asc' ? 1 : -1;
  return visits
    .filter((visit) => FILTERS[filter](visit) && matchesSearch(visit, search.trim()))
    .sort((a, b) => compare(value(a), value(b), direction));
}

export function countByFilter(visits: readonly VisitDTO[]): Record<VisitFilter, number> {
  const counts = { all: 0, completed: 0, onSite: 0, discrepancy: 0, walkIn: 0 };
  for (const visit of visits)
    for (const filter of VISIT_FILTERS) if (FILTERS[filter](visit)) counts[filter] += 1;
  return counts;
}
