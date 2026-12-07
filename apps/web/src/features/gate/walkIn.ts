/**
 * Оформление машины без записи по чтению камеры: после создания визита чтение нужно связать с ним.
 * Отдельно от хуков — чтобы проверить разбор ответов сервера без React.
 */
import { endpoints, type VisitDTO } from '@tz/shared';
import { isApiError, type ApiCaller, type ApiError } from '@/lib/api';

export interface WalkInResult {
  visit: VisitDTO;
  /**
   * Машина оформлена и пропущена, но чтение камеры не удалось связать с визитом (например, пропала сеть).
   * Повторять оформление нельзя — визит уже есть; экран только предупреждает охранника.
   */
  linkError: ApiError | null;
}

/**
 * Подтверждение чтения после оформления без записи. Визит к этому моменту уже на КПП и шлагбаум открыт,
 * поэтому конфликт («машина уже на территории») означает, что пропускать больше нечего, — это не ошибка.
 * Остальные ошибки API возвращаем: оформление уже состоялось, откатывать его нельзя.
 */
export async function linkReadToWalkIn(
  api: ApiCaller,
  gateId: string,
  readId: string,
  visitId: string,
): Promise<ApiError | null> {
  try {
    await api(endpoints.gateConfirm, { params: { id: gateId }, body: { readId, visitId, action: 'open' } });
    return null;
  } catch (error) {
    if (!isApiError(error)) throw error;
    return error.code === 'conflict' ? null : error;
  }
}
