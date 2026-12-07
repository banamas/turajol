/**
 * Как показывать чтения номеров на КПП: цвет + иконка + слово (docs/DATA_PRINCIPLES.md §4).
 * Охранник видит не код решения камеры, а ответ «Пропустить / Проверить / Не пускать / Ждать».
 */
import type { PlateReadDTO, VisitDTO } from '@tz/shared';
import { CircleCheck, Hourglass, OctagonX, ScanSearch, type LucideIcon } from 'lucide-react';
import { isTKey, type TFunction } from '@/lib/i18n';
import type { Tone } from '@/ui';

/** Причины, которые сервер ставит после решения охраны (services/gate.ts → confirm). */
const OPERATOR_OPEN = 'operator_open';

/** Решения, после которых охранник должен что-то сделать сам. */
export function needsOperator(read: PlateReadDTO): boolean {
  if (read.reason === OPERATOR_OPEN) return false;
  return read.decision === 'confirm' || read.decision === 'manual';
}

/** Машину по этому чтению пропустили: автоматически или охрана. */
export function wasAdmitted(read: PlateReadDTO): boolean {
  return read.decision === 'auto_open' || read.reason === OPERATOR_OPEN;
}

/** Ответ охраннику — главное слово экрана КПП. */
export type GateAnswer = 'pass' | 'check' | 'stop' | 'wait';

export interface AnswerMeta {
  tone: Tone;
  icon: LucideIcon;
}

export const ANSWER_META: Readonly<Record<GateAnswer, AnswerMeta>> = {
  pass: { tone: 'success', icon: CircleCheck },
  check: { tone: 'warning', icon: ScanSearch },
  stop: { tone: 'danger', icon: OctagonX },
  wait: { tone: 'neutral', icon: Hourglass },
};

/**
 * «Проверить» бывает двух сортов: номер похож на записанный (янтарный — внимание)
 * и записи нет / машина уже внутри (красный — нужно решение охраны).
 */
export function checkTone(read: PlateReadDTO): Tone {
  return read.decision === 'manual' ? 'danger' : 'warning';
}

/** Итог чтения в журнале — прошедшим временем. */
export type ReadOutcome = 'passed' | 'passedByGuard' | 'checked' | 'denied';

export function readOutcome(read: PlateReadDTO): ReadOutcome {
  if (read.decision === 'auto_open') return 'passed';
  if (read.reason === OPERATOR_OPEN) return 'passedByGuard';
  if (read.decision === 'deny') return 'denied';
  return 'checked';
}

export const OUTCOME_META: Readonly<Record<ReadOutcome, AnswerMeta>> = {
  passed: { tone: 'success', icon: CircleCheck },
  passedByGuard: { tone: 'success', icon: CircleCheck },
  checked: { tone: 'warning', icon: ScanSearch },
  denied: { tone: 'danger', icon: OctagonX },
};

/** Цель по задержке «кадр → шлагбаум» (PRODUCT.md G-01). */
export const LATENCY_TARGET_MS = 3_000;

/** Причина решения — код с сервера простыми словами; неизвестный код не показываем охраннику. */
export function reasonText(t: TFunction, reason: string): string | null {
  const key = `gate.reason.${reason}`;
  return isTKey(key) ? t(key) : null;
}

/** Кадр снят ночью в ИК-подсветке (демо-кадры знают это точно; про снимки ANPR-камер — неизвестно). */
export function isNightRead(read: Pick<PlateReadDTO, 'snapshot'>): boolean {
  return read.snapshot?.kind === 'demo' && read.snapshot.night;
}

/**
 * Причина решения по чтению. Ночью камера ошибается чаще — охраннику так и говорим и подсказываем,
 * как сверить: иначе «камера плохо видит» в 3 часа ночи выглядит поломкой.
 */
export function readReasonText(t: TFunction, read: Pick<PlateReadDTO, 'reason' | 'snapshot'>): string | null {
  if (read.reason === 'low_confidence' && isNightRead(read)) return t('gate.reason.low_confidence_night');
  return reasonText(t, read.reason);
}

/** «По записи» — машина записана на окно; walk_in — приехала без записи (обслуживается в свободные окна). */
export function isBooked(visit: Pick<VisitDTO, 'channel'>): boolean {
  return visit.channel !== 'walk_in';
}
