/**
 * «Выезжайте в …» записанного рейса — то самое время, которое водитель видел на карточке окна,
 * когда записывался. Сервер считает его от обстановки на дороге в момент запроса (SlotDTO.leaveAt),
 * и через минуту оно может сдвинуться на шаг округления: карточка показала бы «выезд в 08:30»,
 * а билет — «Выезжайте 08:35». Поэтому билет, карта рейса и календарь берут обещанное время отсюда.
 * Ключ — рейс и окно: новое окно (перенос, «заехать раньше», «опаздываю») — новое время.
 */
import { z } from 'zod';
import { createPersistentStore, useStoreValue } from './persistentStore';

/** Сколько последних рейсов помнить — больше водителю не нужно. */
const MAX_DEPARTURES = 20;

const DeparturesSchema = z.object({
  /** [«рейс:начало окна», когда выезжать] — по порядку записи, старые вытесняются. */
  entries: z.array(z.tuple([z.string(), z.number()])).default([]),
});
type Departures = z.infer<typeof DeparturesSchema>;

const EMPTY: Departures = { entries: [] };

export const departuresStore = createPersistentStore('tz.driver.departures', DeparturesSchema, EMPTY);

export function departureKey(visitId: string, slotStart: number): string {
  return `${visitId}:${slotStart}`;
}

/** Запомненное время выезда; null — для этого окна рейса ещё не запоминали. */
export function rememberedDeparture(state: Departures, visitId: string, slotStart: number | null): number | null {
  if (slotStart === null) return null;
  const key = departureKey(visitId, slotStart);
  return state.entries.find(([entryKey]) => entryKey === key)?.[1] ?? null;
}

export const departuresActions = {
  remember(visitId: string, slotStart: number, leaveAt: number): void {
    const key = departureKey(visitId, slotStart);
    departuresStore.setState((state) =>
      rememberedDeparture(state, visitId, slotStart) === leaveAt
        ? state
        : {
            entries: [...state.entries.filter(([entryKey]) => entryKey !== key), [key, leaveAt] as [string, number]].slice(
              -MAX_DEPARTURES,
            ),
          },
    );
  },
  /** Выход из аккаунта: телефон бывает общим. */
  clear(): void {
    departuresStore.reset();
  },
};

export function useRememberedDeparture(visitId: string, slotStart: number | null): number | null {
  return useStoreValue(departuresStore, (state) => rememberedDeparture(state, visitId, slotStart));
}
