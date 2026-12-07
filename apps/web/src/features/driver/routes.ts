/**
 * Адреса экранов водителя. Шаги записи — в адресе (а не во внутреннем состоянии), поэтому
 * системная кнопка «Назад» на Android возвращает на предыдущий шаг, а не выкидывает из записи.
 * Запись — два шага: груз (машина, накладная или груз и поставщик) → день и окно на одном экране.
 *
 * Разделы (нижнее меню): «Рейс» (карта) — home, «Записи» — records, «Профиль» — profile.
 */
import type { BookingDay } from './model/schedule';

const BASE = '/driver';

export interface CargoChoice {
  plate: string;
  materialId: string;
  supplierId: string | null;
  waybillId: string | null;
}

/** Груз из адреса шага записи; null — адрес неполный (открыли не с первого шага). */
export function readCargo(params: URLSearchParams): CargoChoice | null {
  const plate = params.get('plate');
  const materialId = params.get('material');
  if (!plate || !materialId) return null;
  return { plate, materialId, supplierId: params.get('supplier'), waybillId: params.get('waybill') };
}

function withQuery(path: string, query: Record<string, string | null | undefined>): string {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) if (value) search.set(key, value);
  const serialized = search.toString();
  return serialized ? `${path}?${serialized}` : path;
}

/** Раздел «Записи»: будущие и прошлые рейсы. */
const RECORDS = `${BASE}/records`;

export const driverPaths: {
  readonly home: string;
  readonly pass: string;
  readonly records: string;
  readonly history: string;
  readonly profile: string;
  readonly notifications: string;
  readonly addVehicle: string;
  readonly book: (plate?: string | null) => string;
  readonly bookMaterial: (plate: string) => string;
  readonly bookSupplier: (plate: string, materialId: string) => string;
  readonly bookDay: (cargo: CargoChoice) => string;
  readonly bookSlot: (cargo: CargoChoice, day?: BookingDay | string) => string;
  readonly booked: (visitId: string) => string;
  readonly reschedule: (day?: BookingDay | string) => string;
  readonly trip: (visitId: string) => string;
} = {
  home: BASE,
  pass: `${BASE}/pass`,
  records: RECORDS,
  /** Старое имя раздела «Записи» (история рейсов) — тот же адрес. */
  history: RECORDS,
  profile: `${BASE}/profile`,
  notifications: `${BASE}/notifications`,
  addVehicle: `${BASE}/vehicles/new`,
  book: (plate?: string | null) => withQuery(`${BASE}/book`, { plate }),
  bookMaterial: (plate: string) => withQuery(`${BASE}/book/material`, { plate }),
  bookSupplier: (plate: string, materialId: string) =>
    withQuery(`${BASE}/book/supplier`, { plate, material: materialId }),
  /** После выбора груза — экран дня и окна (отдельного шага «день» больше нет: день — чипами). */
  bookDay: (cargo: CargoChoice) => driverPaths.bookSlot(cargo),
  /** Шаг 2 записи — день (чипы) и окно; груз уже выбран. day — 'today' | 'tomorrow' | 'YYYY-MM-DD'. */
  bookSlot: (cargo: CargoChoice, day?: BookingDay | string): string =>
    withQuery(`${BASE}/book/slot`, {
      plate: cargo.plate,
      material: cargo.materialId,
      supplier: cargo.supplierId,
      waybill: cargo.waybillId,
      day,
    }),
  booked: (visitId: string) => `${BASE}/book/done/${encodeURIComponent(visitId)}`,
  reschedule: (day?: BookingDay | string) => withQuery(`${BASE}/reschedule`, { day }),
  trip: (visitId: string) => `${BASE}/trip/${encodeURIComponent(visitId)}`,
};

/** Состояние перехода на билет записи: первая запись водителя — предложить установить приложение. */
export interface BookedRouteState {
  firstBooking: boolean;
}

/** Состояние перехода на экран рейса: открыт в момент завершения — показать благодарность и серию. */
export interface TripRouteState {
  celebrate: boolean;
}
