/**
 * Как читать результат взвешивания (docs/research/algorithms.md §3, PRODUCT.md W-02):
 *  - привоз: брутто — первое взвешивание (въезд гружёным), тара — второе (выезд пустым);
 *  - вывоз: тара — первое (въезд пустым), брутто — второе (выезд гружёным);
 *  - расхождение Δ = по накладной − нетто: Δ > 0 — по факту меньше, чем в накладной.
 */
import type { Direction, VisitDTO, WeightVerdict } from '@tz/shared';
import { CircleCheck, FileQuestion, OctagonAlert, TriangleAlert, type LucideIcon } from 'lucide-react';
import type { Tone } from '@/ui';

export interface GrossTare {
  grossKg: number;
  tareKg: number;
}

export function grossAndTare(direction: Direction, firstKg: number, secondKg: number): GrossTare {
  return direction === 'inbound'
    ? { grossKg: firstKg, tareKg: secondKg }
    : { grossKg: secondKg, tareKg: firstKg };
}

/** Какое взвешивание ждёт машина: первое (на въезде) или второе (на выезде). */
export type WeighStep = 'first' | 'second';

export function nextWeighStep(visit: Pick<VisitDTO, 'weights'>): WeighStep {
  return visit.weights.firstKg === null ? 'first' : 'second';
}

/** Что взвешиваем в этот раз: гружёную машину или пустую. */
export function weighsLoaded(direction: Direction, step: WeighStep): boolean {
  return (direction === 'inbound') === (step === 'first');
}

export type DiscrepancyKind = 'less' | 'more' | 'exact';

export function discrepancyKind(diffKg: number): DiscrepancyKind {
  if (diffKg > 0) return 'less';
  if (diffKg < 0) return 'more';
  return 'exact';
}

/** Стоимость расхождения по цене материала, ₸ (сколько завод переплатил бы за недовезённое). */
export function discrepancyCostKzt(diffKg: number, priceKztPerT: number): number {
  return (Math.abs(diffKg) / 1000) * priceKztPerT;
}

export interface VerdictMeta {
  tone: Tone;
  icon: LucideIcon;
}

/** Вердикт: цвет + иконка + слово (слово — scale.verdict.*). null — накладной нет, сверять не с чем. */
export const VERDICT_META: Readonly<Record<WeightVerdict | 'none', VerdictMeta>> = {
  ok: { tone: 'success', icon: CircleCheck },
  warning: { tone: 'warning', icon: TriangleAlert },
  critical: { tone: 'danger', icon: OctagonAlert },
  none: { tone: 'neutral', icon: FileQuestion },
};

/** Разумные пределы веса автопоезда при ручной фиксации, кг: защита от опечатки «лишний ноль» и пустой платформы. */
export const MANUAL_KG_MIN = 1_000;
export const MANUAL_KG_MAX = 80_000;

/**
 * Вес для ручной фиксации: округлён до килограмма и в разумных пределах, иначе null.
 * Показание табло тоже уходит как ручной вес: сервер сам фиксирует только устойчивый вес,
 * а ручная кнопка нужна именно тогда, когда вес не успокаивается.
 */
export function manualCaptureKg(kg: number | null): number | null {
  if (kg === null || !Number.isFinite(kg)) return null;
  const rounded = Math.round(kg);
  return rounded >= MANUAL_KG_MIN && rounded <= MANUAL_KG_MAX ? rounded : null;
}

/** Последнее взвешивание визита (для сортировки журнала), мс. */
export function lastWeighedAt(visit: Pick<VisitDTO, 'times'>): number {
  return visit.times.weigh2At ?? visit.times.weigh1At ?? 0;
}
