/**
 * Шаги «что везёте» в записи: какая машина, откуда груз, куда дальше. Пропускаем шаг,
 * если выбора нет (единственный поставщик) — каждое лишнее касание отнимает внимание водителя.
 */
import type { MaterialDTO, SupplierDTO, VehicleDTO } from '@tz/shared';
import { useCallback } from 'react';
import { useNavigate } from 'react-router';
import { useBootstrap } from '@/lib/bootstrap';
import { driverPaths } from '../routes';
import { usePrefs } from '../storage/prefs';

/** Поставщики (для сырья) или клиенты (для продукции) этого материала; перевозчики — не источник груза. */
export function suppliersFor(suppliers: readonly SupplierDTO[], materialId: string): SupplierDTO[] {
  return suppliers.filter(
    (supplier) => supplier.kind !== 'carrier' && supplier.materialIds.includes(materialId),
  );
}

/** Машина для записи: из адреса, иначе прошлая, иначе первая. null — машин нет. */
export function useChosenPlate(
  vehicles: readonly VehicleDTO[] | undefined,
  requested: string | null,
): string | null {
  const lastPlate = usePrefs((prefs) => prefs.lastPlate);
  if (!vehicles || vehicles.length === 0) return null;
  const has = (plate: string | null) => plate !== null && vehicles.some((vehicle) => vehicle.plate === plate);
  if (has(requested)) return requested;
  if (has(lastPlate)) return lastPlate;
  return vehicles[0]?.plate ?? null;
}

/** После выбора груза: к выбору поставщика, если их несколько, иначе сразу к выбору дня. */
export function useMaterialNavigation(): (plate: string, material: MaterialDTO) => void {
  const navigate = useNavigate();
  const { suppliers } = useBootstrap();
  return useCallback(
    (plate, material) => {
      const options = suppliersFor(suppliers, material.id);
      if (options.length > 1) {
        navigate(driverPaths.bookSupplier(plate, material.id));
        return;
      }
      navigate(
        driverPaths.bookDay({
          plate,
          materialId: material.id,
          supplierId: options[0]?.id ?? null,
          waybillId: null,
        }),
      );
    },
    [navigate, suppliers],
  );
}
