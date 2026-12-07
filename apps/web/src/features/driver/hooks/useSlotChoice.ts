/**
 * Окна дня и выбранное окно. Главный совет ИИ выбран заранее — на одно касание меньше
 * (умолчание «как советует система», но водитель всегда может выбрать другое).
 */
import type { SlotDTO } from '@tz/shared';
import { usePlantNow } from '@/lib/store';
import { defaultSlot, earliestAvailableStart, recommendedSlots } from '../model/slots';
import { recentPosition } from '../lib/motion';
import { useSlots } from './useBooking';

/** Позиция машины старше 10 мин для подбора окон уже неточна. */
const POSITION_MAX_AGE_MS = 10 * 60_000;

/** Выбранное водителем окно, если оно ещё доступно, иначе — главный совет ИИ. */
function resolveSelection(
  slots: readonly SlotDTO[],
  chosen: number | null,
  currentStart: number | null,
): SlotDTO | null {
  const isPickable = (slot: SlotDTO) => slot.available && slot.start !== currentStart;
  const explicit = slots.find((slot) => slot.start === chosen && isPickable(slot));
  return explicit ?? defaultSlot(slots, isPickable);
}

export interface SlotChoiceRequest {
  materialId: string;
  supplierId: string | null;
  /** День записи 'YYYY-MM-DD' (по заводу). */
  date: string;
  chosen: number | null;
  /** Текущее окно водителя при переносе — его не предлагаем. */
  currentStart: number | null;
}

export function useSlotChoice({ materialId, supplierId, date, chosen, currentStart }: SlotChoiceRequest) {
  const now = usePlantNow(60_000);
  const query = useSlots({ date, materialId, supplierId, position: recentPosition(POSITION_MAX_AGE_MS) });
  const slots = query.data?.slots ?? [];
  return {
    now,
    query,
    slots,
    recommended: recommendedSlots(slots.filter((slot) => slot.start !== currentStart)),
    earliestStart: earliestAvailableStart(slots),
    selected: resolveSelection(slots, chosen, currentStart),
    hasChoice: slots.some((slot) => slot.available && slot.start !== currentStart),
  };
}

export type SlotChoice = ReturnType<typeof useSlotChoice>;
