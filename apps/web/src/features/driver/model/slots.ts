/**
 * Окна записи: какие карточки «ИИ советует» показать сверху. Сами рекомендации и ярлыки ставит
 * сервер (ИИ); клиент берёт не больше двух — по важности «Без очереди» → «Нужен заводу» → «Ближайший» —
 * и раскладывает их по времени, как идёт день. Заранее выбрано самое важное из них.
 */
import type { SlotDTO, SlotTag } from '@tz/shared';

/** Больше двух карточек водитель не сравнивает — остальное в сетке окон ниже. */
export const MAX_RECOMMENDED = 2;

/** Чем меньше, тем важнее для водителя: без очереди — главное, «нужен заводу» — довод ИИ, ближайший — запасной. */
const TAG_PRIORITY: Readonly<Record<SlotTag, number>> = { no_queue: 0, plant_needs: 1, earliest: 2 };

type TaggedSlot = SlotDTO & { tag: SlotTag };

function byPriority(slots: readonly SlotDTO[]): SlotDTO[] {
  const tagged = slots
    .filter((slot): slot is TaggedSlot => slot.available && slot.tag !== null)
    .sort((a, b) => TAG_PRIORITY[a.tag] - TAG_PRIORITY[b.tag] || a.start - b.start);
  if (tagged.length > 0) return tagged.slice(0, MAX_RECOMMENDED);
  // Сервер не пометил ярлыками (например, мало данных) — берём окна, которые он рекомендует, по времени.
  return slots.filter((slot) => slot.available && slot.recommended).slice(0, MAX_RECOMMENDED);
}

/** Карточки «ИИ советует» — по времени начала. */
export function recommendedSlots(slots: readonly SlotDTO[]): SlotDTO[] {
  return byPriority(slots).sort((a, b) => a.start - b.start);
}

/** Окно, выбранное заранее, — самое важное из советов (а не просто самое раннее). */
export function defaultSlot(slots: readonly SlotDTO[], isPickable: (slot: SlotDTO) => boolean): SlotDTO | null {
  return byPriority(slots.filter(isPickable))[0] ?? null;
}

/** Начало самого раннего доступного окна дня: «Без очереди» на нём — это и «Ближайший». */
export function earliestAvailableStart(slots: readonly SlotDTO[]): number | null {
  let earliest: number | null = null;
  for (const slot of slots) if (slot.available && (earliest === null || slot.start < earliest)) earliest = slot.start;
  return earliest;
}

/** «Осталось N мест» показываем, когда мест не больше этого: иначе это шум. */
export const FEW_PLACES = 2;

/** Сколько машин ещё можно записать на окно. */
export function placesLeft(slot: Pick<SlotDTO, 'capacity' | 'booked'>): number {
  return Math.max(0, slot.capacity - slot.booked);
}
