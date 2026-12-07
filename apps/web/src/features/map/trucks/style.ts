/**
 * Цвет машины на карте — один смысл на всех экранах (docs/DATA_PRINCIPLES.md §4):
 *   красный  — нужно действие: поломка, проверка, критичная тревога по рейсу;
 *   янтарный — внимание: риск опоздания, машина стоит в пути, тревога «внимание»;
 *   синий    — идёт процесс: в пути, едет к КПП, на весах, разгрузка;
 *   серый    — ожидание: ждёт вызова на стоянке;
 *   зелёный  — рейс завершён, машина выезжает.
 * Цвет никогда не один: в легенде и карточке — иконка и слово, у красных и янтарных — значок «!».
 */
import { MINUTE, type AlertDTO, type AlertSeverity, type VisitDTO } from '@tz/shared';

export const TRUCK_TONES = ['action', 'attention', 'process', 'wait', 'done'] as const;
export type TruckTone = (typeof TRUCK_TONES)[number];

/** Цвета заливки значка (те же, что токены styles.css: danger, warning, primary, ink-subtle, success). */
export const TRUCK_TONE_COLOR: Readonly<Record<TruckTone, string>> = {
  action: '#DC2626',
  attention: '#D97706',
  process: '#1F5FAE',
  wait: '#66768A',
  done: '#0E9F6E',
};

/** Кто рисуется поверх при наложении: важное — сверху. */
export const TRUCK_TONE_RANK: Readonly<Record<TruckTone, number>> = { action: 5, attention: 4, process: 3, done: 2, wait: 1 };

export type LateRisk = 'low' | 'medium' | 'high';

/**
 * Уровень риска опоздания словами. Порог — тот же, что у планировщика (settings.pLateThreshold):
 * от порога — «высокий» (ИИ предложит перенос), от половины порога — «средний».
 */
export function lateRisk(pLate: number, threshold: number): LateRisk {
  if (pLate >= threshold) return 'high';
  if (pLate >= threshold / 2) return 'medium';
  return 'low';
}

/** Успевает ли машина в пути: вовремя / риск / опоздает / окна нет. */
export type ArrivalOutlook = 'on_time' | 'at_risk' | 'late' | 'no_window';

export interface OutlookSettings {
  readonly pLateThreshold: number;
  readonly graceMin: number;
}

/**
 * «Опоздает» — приедет позже окна и допуска (settings.graceMin) или сломался.
 * «Риск» — приедет после конца окна, но в пределах допуска (успевать — значит в окно), высокий
 * или средний риск опоздания, стоит в пути, сообщил о задержке.
 */
export function arrivalOutlook(visit: VisitDTO, settings: OutlookSettings): ArrivalOutlook {
  if (visit.slotEnd === null) return 'no_window';
  const deadline = visit.slotEnd + settings.graceMin * MINUTE;
  if (visit.eta.at !== null && visit.eta.at > deadline) return 'late';
  if (visit.breakdownAt !== null) return 'late';
  if (visit.eta.at !== null && visit.eta.at > visit.slotEnd) return 'at_risk';
  const risk = visit.eta.pLate === null ? 'low' : lateRisk(visit.eta.pLate, settings.pLateThreshold);
  if (risk !== 'low' || visit.eta.stopped || visit.delayReportedMin !== null) return 'at_risk';
  return 'on_time';
}

const SEVERITY_RANK: Readonly<Record<AlertSeverity, number>> = { info: 0, warning: 1, critical: 2 };

/** Самая серьёзная незакрытая тревога по каждому рейсу. */
export function alertSeverityByVisit(alerts: readonly AlertDTO[]): Map<string, AlertSeverity> {
  const result = new Map<string, AlertSeverity>();
  for (const alert of alerts) {
    if (alert.status === 'resolved' || alert.visitId === null) continue;
    const current = result.get(alert.visitId);
    if (!current || SEVERITY_RANK[alert.severity] > SEVERITY_RANK[current]) result.set(alert.visitId, alert.severity);
  }
  return result;
}

export function truckTone(visit: VisitDTO, alertSeverity: AlertSeverity | undefined, settings: OutlookSettings): TruckTone {
  if (visit.status === 'hold' || visit.breakdownAt !== null || alertSeverity === 'critical') return 'action';
  if (alertSeverity === 'warning') return 'attention';
  switch (visit.status) {
    case 'en_route': {
      const outlook = arrivalOutlook(visit, settings);
      return outlook === 'late' || outlook === 'at_risk' ? 'attention' : 'process';
    }
    case 'arrived':
    case 'booked':
      return 'wait';
    case 'completed':
      return 'done';
    default:
      return 'process';
  }
}
