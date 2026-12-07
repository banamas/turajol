/**
 * Что показывает правая панель и верхняя строка диспетчера — чистые функции над снимком:
 *   «что требует решения» — незакрытые тревоги (кроме справочных) и предложения ИИ;
 *   «кто следующий»       — очередь на въезд в порядке вызова;
 *   «в пути»              — опоздают / риск / вовремя;
 *   «склад»               — только то, чему грозит дефицит или переполнение;
 *   верхняя строка         — пять чисел, по которым видно, всё ли идёт по плану.
 */
import {
  MINUTE,
  type AiDecisionDTO,
  type AlertDTO,
  type AlertSeverity,
  type DashboardSnapshot,
  type MaterialDTO,
  type StockForecastDTO,
  type VisitDTO,
} from '@tz/shared';
import { arrivalOutlook, type OutlookSettings } from '@/features/map/trucks/style';

// ───────────────────────────── Требует решения ─────────────────────────────

export type DecisionItem =
  | { readonly kind: 'alert'; readonly id: string; readonly at: number; readonly severity: AlertSeverity; readonly alert: AlertDTO }
  | { readonly kind: 'suggestion'; readonly id: string; readonly at: number; readonly severity: AlertSeverity; readonly decision: AiDecisionDTO };

const SEVERITY_RANK: Readonly<Record<AlertSeverity, number>> = { critical: 0, warning: 1, info: 2 };

/** Тревога ждёт действия: не решена и не справочная. Принятая («беру») — тоже ждёт, но ниже. */
export function needsAction(alert: AlertDTO): boolean {
  return alert.status !== 'resolved' && alert.severity !== 'info';
}

/**
 * Лента решений: сначала новые критичные, затем «внимание» и предложения ИИ, принятые в работу — ниже;
 * внутри — свежие сверху.
 */
export function decisionItems(alerts: readonly AlertDTO[], decisions: readonly AiDecisionDTO[]): DecisionItem[] {
  const items: DecisionItem[] = [
    ...alerts.filter(needsAction).map((alert): DecisionItem => ({ kind: 'alert', id: alert.id, at: alert.at, severity: alert.severity, alert })),
    ...decisions
      .filter((d) => d.status === 'suggested')
      .map((decision): DecisionItem => ({ kind: 'suggestion', id: decision.id, at: decision.at, severity: 'warning', decision })),
  ];
  const acked = (item: DecisionItem) => (item.kind === 'alert' && item.alert.status === 'ack' ? 1 : 0);
  return items.sort((a, b) => acked(a) - acked(b) || SEVERITY_RANK[a.severity] - SEVERITY_RANK[b.severity] || b.at - a.at || a.id.localeCompare(b.id));
}

/** Что ИИ сделал сам за последний час — чтобы проверить и при необходимости отменить. */
export function recentAiActions(decisions: readonly AiDecisionDTO[], now: number, windowMin = 60): AiDecisionDTO[] {
  return decisions
    .filter((d) => d.by === 'ai' && d.status === 'applied' && d.kind !== 'call' && now - d.at <= windowMin * MINUTE)
    .sort((a, b) => b.at - a.at);
}

// ───────────────────────────── Кто следующий ─────────────────────────────

export interface QueueEntry {
  readonly visit: VisitDTO;
  /** 1 — следующий. */
  readonly position: number;
  /** Сколько ждёт на стоянке, мин. */
  readonly waitedMin: number | null;
}

/** Очередь на въезд: вызванные (едут к КПП), затем ждущие на стоянке по порядку сервера. */
export function callOrder(visits: readonly VisitDTO[], now: number): QueueEntry[] {
  const big = Number.MAX_SAFE_INTEGER;
  const called = visits.filter((v) => v.status === 'called').sort((a, b) => (a.times.calledAt ?? big) - (b.times.calledAt ?? big));
  const waiting = visits
    .filter((v) => v.status === 'arrived')
    .sort(
      (a, b) =>
        (a.queuePosition ?? big) - (b.queuePosition ?? big) ||
        Number(a.standby) - Number(b.standby) ||
        (a.slotStart ?? big) - (b.slotStart ?? big) ||
        (a.times.arrivedAt ?? big) - (b.times.arrivedAt ?? big),
    );
  return [...called, ...waiting].map((visit, index) => ({
    visit,
    position: index + 1,
    waitedMin: visit.times.arrivedAt === null ? null : Math.max(0, Math.round((now - visit.times.arrivedAt) / MINUTE)),
  }));
}

// ───────────────────────────── В пути ─────────────────────────────

export interface OnTheWay {
  /** Не успеют к окну (по прогнозу или поломка). */
  readonly late: readonly VisitDTO[];
  /** Могут не успеть: риск опоздания, стоит, сообщил о задержке. */
  readonly atRisk: readonly VisitDTO[];
  /** Успевают (и машины без окна — без записи / в свободные окна). */
  readonly onTime: readonly VisitDTO[];
}

const byArrival = (a: VisitDTO, b: VisitDTO) =>
  (a.eta.at ?? a.slotStart ?? Number.MAX_SAFE_INTEGER) - (b.eta.at ?? b.slotStart ?? Number.MAX_SAFE_INTEGER) || a.plate.localeCompare(b.plate);

export function onTheWay(visits: readonly VisitDTO[], settings: OutlookSettings): OnTheWay {
  const late: VisitDTO[] = [];
  const atRisk: VisitDTO[] = [];
  const onTime: VisitDTO[] = [];
  for (const visit of visits) {
    if (visit.status !== 'en_route') continue;
    const outlook = visit.breakdownAt !== null ? 'late' : arrivalOutlook(visit, settings);
    if (outlook === 'late') late.push(visit);
    else if (outlook === 'at_risk') atRisk.push(visit);
    else onTime.push(visit);
  }
  return { late: late.sort(byArrival), atRisk: atRisk.sort(byArrival), onTime: onTime.sort(byArrival) };
}

/** На сколько минут позже конца окна приедет (по прогнозу); null — успевает или неизвестно. */
export function minutesLate(visit: VisitDTO): number | null {
  if (visit.eta.at === null || visit.slotEnd === null) return null;
  const late = Math.round((visit.eta.at - visit.slotEnd) / MINUTE);
  return late > 0 ? late : null;
}

// ───────────────────────────── Склад ─────────────────────────────

export interface StockLine {
  readonly material: MaterialDTO;
  readonly forecast: StockForecastDTO;
  /** Машин с этим материалом в пути и на стоянке. */
  readonly trucksComing: number;
}

export interface StockWatch {
  /** Риск или критично — показываем крупно. */
  readonly atRisk: readonly StockLine[];
  /** Остальное — одной строкой «в норме». */
  readonly calmCount: number;
}

const STOCK_RANK = { critical: 0, risk: 1, watch: 2, ok: 3 } as const;

export function stockWatch(materials: readonly MaterialDTO[], forecasts: readonly StockForecastDTO[], visits: readonly VisitDTO[]): StockWatch {
  const byMaterial = new Map(forecasts.map((f) => [f.materialId, f]));
  const coming = new Map<string, number>();
  for (const v of visits) {
    if (v.status === 'en_route' || v.status === 'arrived' || v.status === 'called') coming.set(v.materialId, (coming.get(v.materialId) ?? 0) + 1);
  }
  const lines: StockLine[] = [];
  let calmCount = 0;
  for (const material of materials) {
    const forecast = byMaterial.get(material.id);
    if (forecast && (forecast.status === 'risk' || forecast.status === 'critical')) {
      lines.push({ material, forecast, trucksComing: coming.get(material.id) ?? 0 });
    } else {
      calmCount += 1;
    }
  }
  return { atRisk: lines.sort((a, b) => STOCK_RANK[a.forecast.status] - STOCK_RANK[b.forecast.status] || b.forecast.urgency - a.forecast.urgency), calmCount };
}

/**
 * На сколько хватит, часов: сырьё — до минимального остатка, продукция — до заполнения склада.
 * null — в горизонте прогноза не грозит.
 */
export function hoursLeft(material: MaterialDTO, forecast: StockForecastDTO | undefined): number | null {
  if (!forecast) return null;
  if (material.direction === 'inbound') return forecast.hoursToMin ?? (forecast.coverDays < 365 ? forecast.coverDays * 24 : null);
  return forecast.hoursToFull;
}

// ───────────────────────────── Верхняя строка ─────────────────────────────

export interface TopLine {
  /** Сколько вопросов ждут диспетчера; из них критичных. */
  readonly decide: number;
  readonly critical: number;
  /** Ждут вызова на стоянке; дольше всех — минут. */
  readonly waiting: number;
  readonly longestWaitMin: number | null;
  /** В пути; из них не успеют или под риском. */
  readonly enRoute: number;
  readonly troubled: number;
  /** Среднее ожидание у ворот сегодня (null — ещё никто не въехал) и «до внедрения». */
  readonly gateWaitMin: number | null;
  readonly baselineGateWaitMin: number;
  /** Обслужено сегодня: машин и тонн. */
  readonly completed: number;
  readonly completedTonnes: number;
}

export function topLine(snapshot: Pick<DashboardSnapshot, 'alerts' | 'decisions' | 'visits' | 'kpi'>, settings: OutlookSettings, now: number): TopLine {
  const items = decisionItems(snapshot.alerts, snapshot.decisions);
  const queue = callOrder(snapshot.visits, now).filter((e) => e.visit.status === 'arrived');
  const road = onTheWay(snapshot.visits, settings);
  const waits = queue.map((e) => e.waitedMin).filter((m): m is number => m !== null);
  const tonnes = snapshot.visits.filter((v) => v.status === 'completed').reduce((sum, v) => sum + (v.weights.netKg ?? 0), 0) / 1000;
  return {
    decide: items.length,
    critical: items.filter((i) => i.severity === 'critical').length,
    waiting: queue.length,
    longestWaitMin: waits.length ? Math.max(...waits) : null,
    enRoute: road.late.length + road.atRisk.length + road.onTime.length,
    troubled: road.late.length + road.atRisk.length,
    gateWaitMin: snapshot.kpi.arrivals > 0 ? snapshot.kpi.avgGateWaitMin : null,
    baselineGateWaitMin: snapshot.kpi.baselineGateWaitMin,
    completed: snapshot.kpi.completed,
    completedTonnes: tonnes,
  };
}
