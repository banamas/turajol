/**
 * Данные записи на окно: открытые накладные машины, окна дня с рекомендациями ИИ, сама запись.
 */
import { endpoints, type BodyOf } from '@tz/shared';
import { useApiMutation, useApiQuery } from '@/lib/query';
import { qk } from '@/lib/queryKeys';

/** Загрузка окон меняется, пока водитель выбирает, — освежаем, чтобы не записать на уже занятое. */
const SLOTS_REFRESH_MS = 30_000;

/**
 * Накладные на номер. Ключ — под префиксом ['driver'], чтобы его стирал выход из аккаунта
 * и освежали события визитов (накладная «в пути» → «доставлена»).
 */
export function useWaybills(plate: string | null) {
  return useApiQuery(
    [...qk.driver.all, 'waybills', plate],
    (api, signal) => api(endpoints.driverWaybills, { query: { plate: plate ?? '' }, signal }),
    { enabled: plate !== null },
  );
}

export interface SlotsRequest {
  date: string;
  materialId: string;
  supplierId: string | null;
  /** Где машина сейчас (если водитель разрешил геолокацию) — сервер скроет окна, к которым не успеть. */
  position: { lat: number; lon: number } | null;
}

export interface SlotsOptions {
  enabled?: boolean;
  /** Освежать каждые 30 с (пока водитель выбирает окно). */
  live?: boolean;
}

/** Ключ ['slots', date, materialId] из ARCHITECTURE §8 + поставщик: от него зависит «Выезжайте в …». */
export function useSlots(
  { date, materialId, supplierId, position }: SlotsRequest,
  { enabled = true, live = true }: SlotsOptions = {},
) {
  return useApiQuery(
    [...qk.slots(date, materialId), supplierId],
    (api, signal) =>
      api(endpoints.slots, {
        query: {
          date,
          materialId,
          supplierId: supplierId ?? undefined,
          lat: position?.lat,
          lon: position?.lon,
        },
        signal,
      }),
    { enabled, refetchInterval: live ? SLOTS_REFRESH_MS : false },
  );
}

export type BookRequest = BodyOf<typeof endpoints.driverBook>;

export function useBook() {
  return useApiMutation((api, body: BookRequest) => api(endpoints.driverBook, { body }), {
    invalidate: [qk.driver.current],
    // Ошибки записи («мест нет», «машина уже записана») показываем на экране записи, с действием.
    errorToast: false,
  });
}

export interface RescheduleRequest {
  visitId: string;
  slotStart: number;
}

/** «Выбрать другое» вместо окна, предложенного ИИ: водитель сохраняет контроль над своим временем. */
export function useReschedule() {
  return useApiMutation(
    (api, { visitId, slotStart }: RescheduleRequest) =>
      api(endpoints.driverReschedule, { params: { id: visitId }, body: { slotStart } }),
    { invalidate: [qk.driver.current], errorToast: false },
  );
}
