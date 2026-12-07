/**
 * Текущий рейс водителя (['driver','current']) — главный источник экрана «Мой рейс».
 *
 * Офлайн-первым: при запуске сразу показываем копию из localStorage (даже без сети),
 * затем освежаем с сервера; каждое обновление (ответ API или событие SSE) снова сохраняется.
 * Если поток событий молчит, раз в минуту спрашиваем сервер сами.
 */
import { endpoints, type VisitDTO } from '@tz/shared';
import type { QueryClient } from '@tanstack/react-query';
import { useEffect, useMemo } from 'react';
import { useApiQuery } from '@/lib/query';
import { qk } from '@/lib/queryKeys';
import {
  readCurrentCache,
  rememberTrip,
  writeCurrentCache,
  type DriverCurrent,
} from '../storage/offlineCache';
import { useDriverSubject } from './useDriverProfile';

const FALLBACK_POLL_MS = 60_000;

export function useCurrentVisit() {
  const subject = useDriverSubject();
  const cached = useMemo(() => (subject === null ? null : readCurrentCache(subject)), [subject]);
  const query = useApiQuery(qk.driver.current, (api, signal) => api(endpoints.driverCurrent, { signal }), {
    enabled: subject !== null,
    initialData: cached?.data,
    initialDataUpdatedAt: cached?.savedAt,
    refetchInterval: FALLBACK_POLL_MS,
  });

  const { data, dataUpdatedAt } = query;
  useEffect(() => {
    if (subject === null || data === undefined) return;
    writeCurrentCache(subject, data, dataUpdatedAt);
    if (data.visit) rememberTrip(subject, data.visit);
  }, [subject, data, dataUpdatedAt]);

  return query;
}

/** Подставить свежий визит из ответа на действие водителя — экран меняется сразу, без ожидания запроса. */
export function patchCurrentVisit(queryClient: QueryClient, visit: VisitDTO): void {
  queryClient.setQueryData<DriverCurrent>(qk.driver.current, (old) => {
    if (!old) return old;
    if (old.visit?.id === visit.id) return { ...old, visit };
    const index = old.upcoming.findIndex((item) => item.id === visit.id);
    if (index < 0) return old;
    const upcoming = [...old.upcoming];
    upcoming[index] = visit;
    return { ...old, upcoming };
  });
}
