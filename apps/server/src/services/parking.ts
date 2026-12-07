/**
 * Машино-места буферной стоянки: за каждой машиной у завода (прибыла или вызвана) закреплено своё место.
 *
 * Правило простое и устойчивое, как у живого сторожа стоянки:
 *   - машина, которая уже стоит, своего места не меняет, пока не уедет на КПП;
 *   - новая машина получает первое свободное место (по номеру), раньше приехавшая — раньше.
 * Водитель видит «Встаньте на место 14», диспетчер — ту же машину на том же месте карты.
 */

export interface ParkedVisit {
  readonly id: string;
  readonly arrivedAt: number | null;
}

/**
 * Новые закрепления мест (visitId → номер места 1…capacity).
 * prev — закрепления с прошлого расчёта; visits — машины, которые стоят сейчас.
 * Мест не хватило — номер не выдаём (null у DTO): лучше «встаньте на свободное место», чем чужой номер.
 */
export function assignStalls(
  prev: ReadonlyMap<string, number>,
  visits: readonly ParkedVisit[],
  capacity: number,
): Map<string, number> {
  const next = new Map<string, number>();
  const taken = new Set<number>();
  for (const visit of visits) {
    const kept = prev.get(visit.id);
    if (kept !== undefined && kept >= 1 && kept <= capacity && !taken.has(kept)) {
      next.set(visit.id, kept);
      taken.add(kept);
    }
  }
  const newcomers = visits
    .filter((visit) => !next.has(visit.id))
    .sort(
      (a, b) =>
        (a.arrivedAt ?? Number.MAX_SAFE_INTEGER) - (b.arrivedAt ?? Number.MAX_SAFE_INTEGER) || a.id.localeCompare(b.id),
    );
  let cursor = 1;
  for (const visit of newcomers) {
    while (cursor <= capacity && taken.has(cursor)) cursor++;
    if (cursor > capacity) break;
    next.set(visit.id, cursor);
    taken.add(cursor);
  }
  return next;
}
