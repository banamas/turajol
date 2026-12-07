/**
 * Рейсы водителя: история (['driver','history']) и поиск одного рейса по id — для экрана рейса,
 * чека взвешивания и итога. У водителя нет «детального» эндпоинта, поэтому рейс ищем в текущем,
 * в истории и в офлайн-копии (там он есть, даже если сети нет).
 */
import { endpoints, type VisitDTO } from '@tz/shared';
import { useMemo } from 'react';
import { useApiQuery } from '@/lib/query';
import { qk } from '@/lib/queryKeys';
import { findCachedTrip } from '../storage/offlineCache';
import { useCurrentVisit } from './useCurrentVisit';
import { useDriverSubject } from './useDriverProfile';

export function useHistory() {
  return useApiQuery(qk.driver.history, (api, signal) => api(endpoints.driverHistory, { signal }));
}

export interface TripLookup {
  visit: VisitDTO | null;
  /** Ещё ищем (история грузится, офлайн-копии нет). */
  loading: boolean;
}

export function useTrip(visitId: string | undefined): TripLookup {
  const subject = useDriverSubject();
  const current = useCurrentVisit();
  const history = useHistory();
  return useMemo(() => {
    if (!visitId) return { visit: null, loading: false };
    const live = [current.data?.visit, ...(current.data?.upcoming ?? []), ...(history.data ?? [])].find(
      (visit) => visit?.id === visitId,
    );
    const visit = live ?? (subject === null ? null : findCachedTrip(subject, visitId));
    return { visit, loading: visit === null && history.isPending };
  }, [visitId, subject, current.data, history.data, history.isPending]);
}
