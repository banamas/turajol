/**
 * Снимок обстановки (GET /api/dashboard/snapshot) — единственный источник данных экрана диспетчера.
 * Свежесть держит RealtimeProvider: события visit/alert/ai_decision/gate/stock инвалидируют ['snapshot'],
 * а визит подставляется в снимок мгновенно. Опрос раз в 15 с — страховка, если поток событий прервался.
 *
 * Экран загружает снимок один раз и раздаёт его панелям через контекст вместе с индексами,
 * чтобы каждая панель не строила свои Map по сотне визитов.
 */
import { endpoints, type DashboardSnapshot, type StockForecastDTO, type VisitDTO } from '@tz/shared';
import { createContext, useContext, useMemo, type ReactNode } from 'react';
import { useApiQuery } from '@/lib/query';
import { qk } from '@/lib/queryKeys';

const SAFETY_REFETCH_MS = 15_000;

export function useSnapshotQuery() {
  return useApiQuery(qk.snapshot, (api, signal) => api(endpoints.snapshot, { signal }), {
    refetchInterval: SAFETY_REFETCH_MS,
  });
}

export interface DispatcherData {
  readonly snapshot: DashboardSnapshot;
  /** Реальное время (Date.now()) получения снимка — чтобы сравнивать с живыми событиями. */
  readonly updatedAt: number;
  visitById(id: string): VisitDTO | undefined;
  forecastOf(materialId: string): StockForecastDTO | undefined;
}

const DispatcherDataContext = createContext<DispatcherData | null>(null);

export interface DispatcherDataProviderProps {
  snapshot: DashboardSnapshot;
  updatedAt: number;
  children: ReactNode;
}

export function DispatcherDataProvider({ snapshot, updatedAt, children }: DispatcherDataProviderProps) {
  const value = useMemo((): DispatcherData => {
    const visits = new Map(snapshot.visits.map((v) => [v.id, v]));
    const forecasts = new Map(snapshot.stock.map((f) => [f.materialId, f]));
    return {
      snapshot,
      updatedAt,
      visitById: (id) => visits.get(id),
      forecastOf: (materialId) => forecasts.get(materialId),
    };
  }, [snapshot, updatedAt]);
  return <DispatcherDataContext.Provider value={value}>{children}</DispatcherDataContext.Provider>;
}

export function useDispatcherData(): DispatcherData {
  const value = useContext(DispatcherDataContext);
  if (!value) throw new Error('useDispatcherData() вызван вне <DispatcherDataProvider>');
  return value;
}
