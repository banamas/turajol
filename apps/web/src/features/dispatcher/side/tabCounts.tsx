/**
 * Числа на ярлыках вкладок диспетчера (правая панель и нижний лист на телефоне):
 * сколько решений, в очереди, в пути, сырья под угрозой. Важное — красным и всегда числом.
 */
import { useMemo } from 'react';
import { useBootstrap } from '@/lib/bootstrap';
import { usePlantNow } from '@/lib/store';
import { cn } from '@/ui';
import { useDispatcherData } from '../data/snapshot';
import { callOrder, decisionItems, onTheWay, stockWatch } from '../model/board';

export interface TabCount {
  readonly count: number;
  readonly urgent: boolean;
}

export type CountKey = 'decide' | 'queue' | 'road' | 'stock';

export function useTabCounts(): Record<CountKey, TabCount> {
  const { snapshot } = useDispatcherData();
  const { settings } = useBootstrap();
  const now = usePlantNow(30_000);
  return useMemo(() => {
    const decide = decisionItems(snapshot.alerts, snapshot.decisions);
    const road = onTheWay(snapshot.visits, { pLateThreshold: settings.pLateThreshold, graceMin: settings.graceMin });
    const stock = stockWatch(snapshot.materials, snapshot.stock, snapshot.visits);
    return {
      decide: { count: decide.length, urgent: decide.some((d) => d.severity === 'critical') },
      queue: { count: callOrder(snapshot.visits, now).length, urgent: false },
      road: { count: road.late.length + road.atRisk.length + road.onTime.length, urgent: road.late.length + road.atRisk.length > 0 },
      stock: { count: stock.atRisk.length, urgent: stock.atRisk.length > 0 },
    };
  }, [snapshot, settings.pLateThreshold, settings.graceMin, now]);
}

export function CountBadge({ count, urgent }: TabCount) {
  if (count === 0) return null;
  return (
    <span className={cn('min-w-5 rounded-full px-1.5 text-center text-xs font-bold leading-5 tabular-nums', urgent ? 'bg-danger text-white' : 'bg-primary-soft text-primary-ink')}>
      {count}
    </span>
  );
}
