/**
 * Уведомления водителя: список (['driver','notifications']) и «прочитано».
 * Прочитанность — не только для значка: ответ на вопрос («Заедете раньше?», «Всё в порядке?»)
 * помечает его уведомление прочитанным, и вопрос закрывается. Показанное подсказкой на экране
 * тоже прочитано (hooks/useLiveFeedback).
 */
import { endpoints, isFinalStatus, type DriverNotificationDTO } from '@tz/shared';
import { useQueryClient } from '@tanstack/react-query';
import { useMemo } from 'react';
import { useApiMutation, useApiQuery } from '@/lib/query';
import { qk } from '@/lib/queryKeys';
import { usePlantNow } from '@/lib/store';
import { countNeedingAction, type LiveVisits } from '../lib/attention';
import { useCurrentVisit } from './useCurrentVisit';

const EMPTY: readonly DriverNotificationDTO[] = [];

export function useNotifications() {
  const query = useApiQuery(
    qk.driver.notifications,
    (api, signal) => api(endpoints.driverNotifications, { signal }),
    {
      refetchInterval: 60_000,
    },
  );
  return { ...query, notifications: query.data ?? EMPTY };
}

/**
 * Число на вкладке «Профиль»: только непрочитанное, что ждёт действия водителя (lib/attention),
 * а не каждый шаг рейса. Показываем его в одном месте — на вкладке.
 */
export function useUnreadCount(): number {
  const { notifications } = useNotifications();
  const live = useLiveVisits();
  const now = usePlantNow(30_000);
  return countNeedingAction(notifications, now, live);
}

/** Незаконченные рейсы водителя со статусами (lib/attention); null — ещё не загружены. */
export function useLiveVisits(): LiveVisits | null {
  const { data } = useCurrentVisit();
  return useMemo(() => {
    if (!data) return null;
    const visits = [data.visit, ...data.upcoming].filter((visit) => visit !== null);
    return new Map(
      visits.filter((visit) => !isFinalStatus(visit.status)).map((visit) => [visit.id, visit.status] as const),
    );
  }, [data]);
}

/** Пометить прочитанными. Сразу меняем локальный список, чтобы значок и вопрос пропали без ожидания сети. */
export function useMarkNotificationsRead() {
  const queryClient = useQueryClient();
  return useApiMutation(
    (api, ids: readonly string[]) => api(endpoints.driverReadNotifications, { body: { ids: [...ids] } }),
    {
      errorToast: false,
      // Список мог обновиться по событию раньше, чем сервер записал «прочитано», — сверяемся после ответа.
      invalidate: [qk.driver.notifications],
      onMutate: (ids) => {
        const read = new Set(ids);
        queryClient.setQueryData<DriverNotificationDTO[]>(qk.driver.notifications, (old) =>
          old?.map((notification) =>
            read.has(notification.id) ? { ...notification, read: true } : notification,
          ),
        );
      },
    },
  );
}
