import { endpoints, type VehicleType } from '@tz/shared';
import { useApiMutation, useApiQuery } from '@/lib/query';
import { qk } from '@/lib/queryKeys';

/** Машины водителя — меняются только когда он сам добавляет новую. */
const VEHICLES_STALE_MS = 5 * 60_000;

export function useVehicles() {
  return useApiQuery(qk.driver.vehicles, (api, signal) => api(endpoints.driverVehicles, { signal }), {
    staleTime: VEHICLES_STALE_MS,
  });
}

export interface NewVehicle {
  plate: string;
  type: VehicleType;
}

export function useAddVehicle() {
  return useApiMutation((api, body: NewVehicle) => api(endpoints.driverAddVehicle, { body }), {
    invalidate: [qk.driver.vehicles],
    // Ошибку («неверный номер», «уже добавлена») форма показывает под кнопкой.
    errorToast: false,
  });
}
