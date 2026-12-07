/**
 * Действия диспетчера (мутации API). После успеха — понятный тост и обновление снимка;
 * ошибки показывает useApiMutation (тост с текстом из common.errors.*).
 */
import {
  endpoints,
  type AiDecisionDTO,
  type AlertDTO,
  type BodyOf,
  type QueueMove,
  type ResOf,
  type SettingsDTO,
  type VisitDTO,
} from '@tz/shared';
import { useQueryClient } from '@tanstack/react-query';
import type { ApiCaller } from '@/lib/api';
import { useT } from '@/lib/i18n';
import { useApiMutation } from '@/lib/query';
import { qk } from '@/lib/queryKeys';
import { toast } from '@/lib/toast';
import { useFormat } from '@/lib/useFormat';

type VisitCommand<V> = (api: ApiCaller, vars: V) => Promise<VisitDTO>;

/** Команда над визитом: обновить снимок, карточку визита и журнал решений, затем показать итог. */
function useVisitCommand<V extends { id: string }>(command: VisitCommand<V>, describe: (visit: VisitDTO) => string) {
  const queryClient = useQueryClient();
  return useApiMutation(command, {
    invalidate: [qk.snapshot, qk.decisions],
    onSuccess: async (visit, vars) => {
      await queryClient.invalidateQueries({ queryKey: qk.visit(vars.id) });
      toast.success(describe(visit));
    },
  });
}

export function useCallVisit() {
  const t = useT();
  return useVisitCommand(
    (api, { id }: { id: string }) => api(endpoints.visitCall, { params: { id }, body: {} }),
    () => t('dispatcher.drawer.actions.called'),
  );
}

export function useRecallVisit() {
  const t = useT();
  const f = useFormat();
  return useVisitCommand(
    (api, { id }: { id: string }) => api(endpoints.visitRecall, { params: { id }, body: {} }),
    (visit) => t('dispatcher.queueControl.recalled', { plate: f.plate(visit.plate) }),
  );
}

/** Ручной порядок очереди: первой, выше, ниже, вернуть в общий порядок ИИ. */
export function useQueueMove() {
  const t = useT();
  const f = useFormat();
  return useVisitCommand(
    (api, { id, move }: { id: string; move: QueueMove }) => api(endpoints.visitQueueMove, { params: { id }, body: { move } }),
    (visit) =>
      visit.queuePinned
        ? t('dispatcher.queueControl.moved', { plate: f.plate(visit.plate), position: visit.queuePosition ?? '—' })
        : t('dispatcher.queueControl.unpinned', { plate: f.plate(visit.plate) }),
  );
}

export function useQueueReset() {
  const t = useT();
  return useApiMutation((api, _vars: void) => api(endpoints.queueReset, { body: {} }), {
    invalidate: [qk.snapshot],
    onSuccess: () => toast.success(t('dispatcher.queueControl.resetDone')),
  });
}

/** Пауза автовызова на КПП: ИИ перестаёт вызывать машины, вызывает только диспетчер. */
export function useCallsPause() {
  const t = useT();
  return useApiMutation((api, paused: boolean) => api(endpoints.settingsPatch, { body: { callsPaused: paused } }), {
    invalidate: [qk.bootstrap, qk.snapshot],
    onSuccess: (settings) => toast.success(t(settings.callsPaused ? 'dispatcher.queueControl.pausedToast' : 'dispatcher.queueControl.resumedToast')),
  });
}

export function useMoveVisit() {
  const t = useT();
  const f = useFormat();
  return useVisitCommand(
    (api, { id, slotStart }: { id: string; slotStart: number }) =>
      api(endpoints.visitMove, { params: { id }, body: { slotStart } }),
    (visit) =>
      t('dispatcher.drawer.actions.moved', {
        window: visit.slotStart !== null && visit.slotEnd !== null ? f.window(visit.slotStart, visit.slotEnd) : '—',
      }),
  );
}

export function useHoldVisit() {
  const t = useT();
  return useVisitCommand(
    (api, { id, reason }: { id: string; reason: string }) => api(endpoints.visitHold, { params: { id }, body: { reason } }),
    () => t('dispatcher.drawer.actions.held'),
  );
}

export function useReleaseVisit() {
  const t = useT();
  return useVisitCommand(
    (api, { id }: { id: string }) => api(endpoints.visitRelease, { params: { id }, body: {} }),
    () => t('dispatcher.drawer.actions.released'),
  );
}

export function useCancelVisit() {
  const t = useT();
  return useVisitCommand(
    (api, { id, reason }: { id: string; reason?: string }) =>
      api(endpoints.visitCancel, { params: { id }, body: reason ? { reason } : {} }),
    () => t('dispatcher.drawer.actions.cancelled'),
  );
}

export type CreateVisitBody = BodyOf<typeof endpoints.visitCreate>;

/** Запись по звонку или регистрация без записи. Итог (тост, открытие карточки) решает форма. */
export function useCreateVisit() {
  return useApiMutation((api, body: CreateVisitBody) => api(endpoints.visitCreate, { body }), {
    invalidate: [qk.snapshot, qk.sms],
  });
}

export type AlertAction = 'ack' | 'resolve';

export function useAlertCommand() {
  return useApiMutation(
    (api, { id, action }: { id: string; action: AlertAction }): Promise<AlertDTO> =>
      api(action === 'ack' ? endpoints.alertAck : endpoints.alertResolve, { params: { id }, body: {} }),
    { invalidate: [qk.snapshot, qk.alerts] },
  );
}

export type DecisionAction = 'apply' | 'reject' | 'revert';

const DECISION_ENDPOINT = {
  apply: endpoints.decisionApply,
  reject: endpoints.decisionReject,
  revert: endpoints.decisionRevert,
} as const;

export interface DecisionCommand {
  readonly id: string;
  /** Рейс решения — чтобы обновить и его карточку, а не только снимок. */
  readonly visitId: string;
  readonly action: DecisionAction;
}

export function useDecisionCommand() {
  const t = useT();
  const queryClient = useQueryClient();
  return useApiMutation(
    (api, { id, action }: DecisionCommand): Promise<AiDecisionDTO> => api(DECISION_ENDPOINT[action], { params: { id }, body: {} }),
    {
      invalidate: [qk.snapshot, qk.decisions],
      onSuccess: async (_decision, { visitId, action }) => {
        // «Отклонить» визит не меняет, и события visit не будет — карточку рейса обновляем сами.
        await queryClient.invalidateQueries({ queryKey: qk.visit(visitId) });
        const message = {
          apply: t('dispatcher.decisions.applied'),
          reject: t('dispatcher.decisions.rejected'),
          revert: t('dispatcher.decisions.reverted'),
        }[action];
        toast.success(message);
      },
      onError: (_error, { visitId }) => {
        // Чаще всего это 409: решение уже изменилось (ИИ, другой диспетчер). Показываем, как есть сейчас,
        // чтобы на экране не остались кнопки, которые снова получат отказ.
        for (const queryKey of [qk.snapshot, qk.decisions, qk.visit(visitId)]) void queryClient.invalidateQueries({ queryKey });
      },
    },
  );
}

export type SettingsPatch = Partial<
  Pick<SettingsDTO, 'aiMode' | 'graceMin' | 'slotCapacity' | 'pLateThreshold' | 'callAheadMin' | 'callsPaused'>
>;

export function useSettingsPatch() {
  const t = useT();
  return useApiMutation(
    (api, patch: SettingsPatch): Promise<ResOf<typeof endpoints.settingsPatch>> => api(endpoints.settingsPatch, { body: patch }),
    {
      // Настройки живут в bootstrap; сервер ещё и пришлёт событие settings — тогда обновится всё.
      invalidate: [qk.bootstrap, qk.snapshot],
      onSuccess: () => toast.success(t('dispatcher.settings.saved')),
    },
  );
}
