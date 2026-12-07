/**
 * Ссылки «Маршрут до КПП» во внешний навигатор — до ворот из ГИС-слоя завода (bootstrap.site.gate).
 */
import type { SiteDTO } from '@tz/shared';
import { useMemo } from 'react';
import { useBootstrap } from '@/lib/bootstrap';
import { directionsTo, type NavigatorLinks } from '../model/navigator';

/**
 * null — ГИС-слоя нет (сохранённый без связи ответ /api/bootstrap от сервера прошлой версии)
 * или координаты ворот негодные: тогда строку маршрута просто не показываем.
 */
export function useGateDirections(): NavigatorLinks | null {
  const { data } = useBootstrap();
  const site: SiteDTO | undefined = data.site;
  const gate = site?.gate;
  const lon = gate?.[0];
  const lat = gate?.[1];
  return useMemo(() => (lon === undefined || lat === undefined ? null : directionsTo([lon, lat])), [lon, lat]);
}
