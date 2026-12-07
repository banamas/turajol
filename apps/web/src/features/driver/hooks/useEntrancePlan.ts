/**
 * План въезда из ГИС-слоя завода (bootstrap.site) — считается один раз на площадку и вид.
 */
import type { SiteDTO } from '@tz/shared';
import { useMemo } from 'react';
import { useBootstrap } from '@/lib/bootstrap';
import { useT } from '@/lib/i18n';
import { buildEntrancePlan, lanePosition, type EntrancePlan, type PlanFocus } from '../model/entrancePlan';

/**
 * null — ГИС-слоя нет: телефон мог открыть сохранённый без связи ответ /api/bootstrap от сервера
 * прошлой версии (до ГИС-слоя). Тогда план просто не рисуем — всё остальное работает.
 */
export function useEntrancePlan(focus: PlanFocus): EntrancePlan | null {
  const { data } = useBootstrap();
  const site: SiteDTO | undefined = data.site;
  return useMemo(() => (site === undefined ? null : buildEntrancePlan(site, focus)), [site, focus]);
}

/** «крайняя левая» — где полоса «По записи» среди полос КПП; null — по генплану не сказать. */
export function useLanePosition(): string | null {
  const t = useT();
  const plan = useEntrancePlan('gate');
  const position = plan === null ? null : lanePosition(plan.lanes);
  if (position === null) return null;
  if (position.kind === 'nth') return t('driver.plan.lanePosition.nth', { n: position.n });
  return t(`driver.plan.lanePosition.${position.kind}`);
}
