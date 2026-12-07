/**
 * Действия демо-пульта: часы, интернет, сценарии, сброс дня, «довезти до завода», режим ИИ.
 * Ответ сервера с часами сразу кладём в живой стор — часы на пульте меняются без ожидания события.
 */
import { endpoints, type AiMode, type ClockDTO, type DemoScenario } from '@tz/shared';
import { useApiMutation } from '@/lib/query';
import { qk } from '@/lib/queryKeys';
import { liveActions } from '@/lib/store';

export interface ClockCommand {
  speed?: number;
  paused?: boolean;
  jumpToMs?: number;
}

function applyClock(clock: ClockDTO): void {
  liveActions.setClock(clock);
}

export function useDemoActions() {
  const clock = useApiMutation((api, body: ClockCommand) => api(endpoints.demoClock, { body }), {
    onSuccess: applyClock,
  });

  const internet = useApiMutation(
    (api, online: boolean) => api(endpoints.demoInternet, { body: { online } }),
    {
      onSuccess: applyClock,
      invalidate: [qk.integration],
    },
  );

  const scenario = useApiMutation(
    (api, name: DemoScenario) => api(endpoints.demoScenario, { body: { scenario: name } }),
    {
      invalidate: [qk.snapshot, qk.alerts, qk.decisions],
    },
  );

  const reset = useApiMutation((api) => api(endpoints.demoReset, { body: {} }));

  const arrive = useApiMutation(
    (api, visitId: string) => api(endpoints.demoArrive, { params: { id: visitId } }),
    {
      invalidate: [qk.snapshot],
    },
  );

  const aiMode = useApiMutation(
    (api, mode: AiMode) => api(endpoints.settingsPatch, { body: { aiMode: mode } }),
    {
      invalidate: [qk.bootstrap],
    },
  );

  return { clock, internet, scenario, reset, arrive, aiMode };
}

export type DemoActions = ReturnType<typeof useDemoActions>;
