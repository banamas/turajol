/**
 * Положения нижней шторки, как в Яндекс Про: свёрнута (строка статуса), половина (статус, факты,
 * действия), развёрнута (шаги рейса и подробности). Высоты — видимая часть шторки над кнопкой этапа.
 * Чистые функции: проверяются тестами без DOM.
 */

export const SHEET_SNAPS = ['collapsed', 'half', 'full'] as const;
export type SheetSnap = (typeof SHEET_SNAPS)[number];

export interface SnapHeights {
  readonly collapsed: number;
  readonly half: number;
  readonly full: number;
}

export interface SnapInput {
  /** Высота области под шторку (от верха карты до меню разделов), px. */
  readonly container: number;
  /** Сверху занято плашкой статуса — шторка её не закрывает, px. */
  readonly topReserve: number;
  /** Кнопка этапа под шторкой, px (0 — кнопки нет). */
  readonly footer: number;
  /** Ручка и строка статуса — видны всегда, px. */
  readonly header: number;
  /** Всё содержимое шторки целиком, px. */
  readonly content: number;
  /** Доля экрана для половины. */
  readonly halfRatio: number;
}

export function snapHeights({ container, topReserve, footer, header, content, halfRatio }: SnapInput): SnapHeights {
  const available = Math.max(header, container - topReserve - footer);
  // Шторка не выше своего содержимого: короткий этап не оставляет пустой белый лист.
  const full = Math.max(header, Math.min(available, content));
  const half = Math.min(full, Math.max(header, Math.round(container * halfRatio) - footer));
  return { collapsed: Math.min(header, full), half, full };
}

/** Сколько различимых положений: короткое содержимое — два или одно. */
export function distinctSnaps(heights: SnapHeights): SheetSnap[] {
  const out: SheetSnap[] = ['collapsed'];
  if (heights.half - heights.collapsed > 24) out.push('half');
  if (heights.full - Math.max(heights.half, heights.collapsed) > 24) out.push('full');
  return out;
}

/** Ближайшее допустимое положение к запрошенному (если такого нет — например, «половина» у короткой шторки). */
export function clampSnap(snap: SheetSnap, heights: SnapHeights): SheetSnap {
  const snaps = distinctSnaps(heights);
  if (snaps.includes(snap)) return snap;
  const target = heights[snap];
  return snaps.reduce((best, s) => (Math.abs(heights[s] - target) < Math.abs(heights[best] - target) ? s : best), snaps[0]!);
}

/** Насколько вперёд «докатывается» шторка после броска пальцем, мс скорости. */
const MOMENTUM_MS = 220;

/**
 * Куда встать после того, как палец отпустил шторку: видимая высота visible, скорость velocity
 * (px/мс, плюс — палец шёл вниз, шторка закрывалась). Бросок проецируется вперёд — как в iOS.
 */
export function pickSnap(heights: SnapHeights, visible: number, velocity: number): SheetSnap {
  const projected = visible - velocity * MOMENTUM_MS;
  const snaps = distinctSnaps(heights);
  return snaps.reduce((best, s) => (Math.abs(heights[s] - projected) < Math.abs(heights[best] - projected) ? s : best), snaps[0]!);
}

/** Сопротивление за краем: палец тянет дальше, шторка — втрое меньше. */
export function rubberBand(value: number, min: number, max: number): number {
  if (value < min) return min - (min - value) / 3;
  if (value > max) return max + (value - max) / 3;
  return value;
}
