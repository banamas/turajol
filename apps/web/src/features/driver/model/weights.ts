/**
 * Чек взвешивания и предупреждение о перегрузе. Числа считает сервер (нетто, разница, допуск, вердикт),
 * здесь — только раскладка «брутто / тара» по направлению рейса, как она напечатана на квитанции.
 */
import type { DriverNotificationDTO, VisitDTO, WeightVerdict } from '@tz/shared';

export interface WeightReceipt {
  /** Машина с грузом. */
  grossKg: number | null;
  /** Пустая машина. */
  tareKg: number | null;
  netKg: number | null;
  /** Вес по накладной. */
  declaredKg: number | null;
  /** По накладной − фактически; > 0 — недовоз. */
  diffKg: number | null;
  diffPct: number | null;
  toleranceKg: number | null;
  verdict: WeightVerdict | null;
  scaleId: string | null;
  /** Время последнего взвешивания. */
  weighedAt: number | null;
  /** Взвешивание завершено (есть оба веса). */
  complete: boolean;
}

type ReceiptSource = Pick<VisitDTO, 'direction' | 'weights' | 'declaredNetKg' | 'weighbridgeId' | 'times'>;

/** null — машину ещё не взвешивали. */
export function weightReceipt(visit: ReceiptSource): WeightReceipt | null {
  const { firstKg, secondKg } = visit.weights;
  if (firstKg === null) return null;
  // Привоз: въезжает гружёной (брутто), выезжает пустой (тара). Вывоз — наоборот.
  const inbound = visit.direction === 'inbound';
  return {
    grossKg: inbound ? firstKg : secondKg,
    tareKg: inbound ? secondKg : firstKg,
    netKg: visit.weights.netKg,
    declaredKg: visit.declaredNetKg,
    diffKg: visit.weights.diffKg,
    diffPct: visit.weights.diffPct,
    toleranceKg: visit.weights.toleranceKg,
    verdict: visit.weights.verdict,
    scaleId: visit.weighbridgeId,
    weighedAt: visit.times.weigh2At ?? visit.times.weigh1At,
    complete: secondKg !== null,
  };
}

/**
 * Итог чека одной строкой простыми словами: совпал ли вес с накладной и на сколько разошёлся.
 * Вердикт и допуск — от сервера; клиент только решает, что сказать водителю.
 *   no_waybill — накладной нет, сравнивать не с чем (строку не показываем);
 *   match      — разница в пределах допуска («Вес совпал с накладной»);
 *   off        — немного больше допуска (вердикт warning);
 *   check      — сильное расхождение, машину проверят (вердикт critical).
 */
export type ReceiptVerdictKind = 'match' | 'off' | 'check';

export interface ReceiptVerdict {
  kind: ReceiptVerdictKind;
  /** Модуль разницы с накладной, кг (0 — совпало точно). */
  diffKg: number;
  /** Привёз меньше, чем в накладной (недовес); false — больше (перевес) или ровно. */
  shortage: boolean;
  toleranceKg: number | null;
}

const VERDICT_KIND: Readonly<Record<WeightVerdict, ReceiptVerdictKind>> = {
  ok: 'match',
  warning: 'off',
  critical: 'check',
};

export function receiptVerdict(receipt: WeightReceipt): ReceiptVerdict | null {
  if (!receipt.complete || receipt.verdict === null || receipt.diffKg === null) return null;
  return {
    kind: VERDICT_KIND[receipt.verdict],
    diffKg: Math.abs(Math.round(receipt.diffKg)),
    shortage: receipt.diffKg > 0,
    toleranceKg: receipt.toleranceKg,
  };
}

/**
 * Перегруз, который посчитал сервер при взвешивании (параметр overloadKg уведомления «weighed»), кг > 0.
 * Показываем до выезда, пока ещё можно отгрузить лишнее: на трассе это штраф 40–1000 МРП.
 */
export function overloadFromNotifications(
  notifications: readonly DriverNotificationDTO[],
  visitId: string,
): number | null {
  let latest: DriverNotificationDTO | null = null;
  for (const notification of notifications) {
    if (notification.visitId !== visitId || notification.kind !== 'weighed') continue;
    if (latest === null || notification.at > latest.at) latest = notification;
  }
  const excess = latest?.params.overloadKg;
  return typeof excess === 'number' && excess > 0 ? excess : null;
}
