/**
 * Нажатия водителя по рейсу («Я выехал», «Опаздываю», «Поломка», «Еду»…).
 * Есть связь — отправляем сразу и подставляем ответ сервера в экран.
 * Связи нет — ставим в очередь исходящих и честно говорим: «Отправим, как только появится сеть».
 */
import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { ApiError } from '@/lib/api';
import { useApi } from '@/lib/auth';
import { useErrorMessage } from '@/lib/errors';
import { useT } from '@/lib/i18n';
import { qk } from '@/lib/queryKeys';
import { toast } from '@/ui';
import { isOfflineError, performAction, tapPlantTime, type ActionResult } from '../lib/visitActions';
import { outboxActions, type QueuedAction } from '../storage/outbox';
import { patchCurrentVisit } from './useCurrentVisit';

export type ActionOutcome = { sent: true; result: ActionResult } | { sent: false };

export function useVisitAction() {
  const api = useApi();
  const queryClient = useQueryClient();
  const t = useT();
  const describeError = useErrorMessage();

  return useMutation<ActionOutcome, ApiError, QueuedAction>({
    mutationFn: async (action) => {
      // Момент нажатия — до запроса: без связи запрос может висеть до таймаута.
      const tappedAt = tapPlantTime();
      try {
        // Со связью сервер сам знает момент нажатия — его часы и есть часы завода.
        return { sent: true, result: await performAction(api, action) };
      } catch (error) {
        if (!isOfflineError(error)) throw error;
        outboxActions.enqueue(action, tappedAt);
        return { sent: false };
      }
    },
    onSuccess: async (outcome) => {
      if (!outcome.sent) {
        toast.warning(t('driver.outbox.queuedTitle'), { description: t('driver.outbox.queuedBody') });
        return;
      }
      patchCurrentVisit(queryClient, outcome.result.visit);
      await queryClient.invalidateQueries({ queryKey: qk.driver.all });
    },
    onError: (error) => {
      toast.error(describeError(error));
    },
  });
}
