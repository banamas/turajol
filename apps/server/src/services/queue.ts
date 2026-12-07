/**
 * Очередь на въезд среди машин у завода (прибыли или вызваны): кто следующий.
 * Порядок повторяет вызов на КПП в domain/replan (callNext), чтобы «Вы 4-й» на экране водителя
 * совпадало с тем, кого ИИ действительно вызовет:
 *   1) уже вызванные — по времени вызова;
 *   1½) поставленные диспетчером вручную — в его порядке (ручное решение важнее правил ИИ);
 *   2) ждущие дольше agingMin (F4) — дольше ждал, раньше въедет;
 *   3) машины в своём окне (вызывают за callAheadMin до начала) — по началу окна, срочное сырьё
 *      вперёд, затем по времени приезда;
 *   4) машины без окна (режим ожидания, F3) — по приоритету π: ими ИИ заполняет просветы;
 *   5) приехавшие раньше своего окна — по началу окна: их не вызывают до окна (разве что F4),
 *      поэтому они не могут стоять впереди тех, кого вызовут раньше.
 */
import type { ReasonCode, VisitStatus } from '@tz/shared';
import { MINUTE } from '@tz/shared';
import type { FairnessParams } from '../domain/params';

export interface QueueVisit {
  readonly id: string;
  readonly status: VisitStatus;
  readonly slotStart: number | null;
  readonly standby: boolean;
  readonly arrivedAt: number | null;
  readonly calledAt: number | null;
  readonly materialId: string;
  readonly earlyReport: boolean;
  readonly delayReportedMin: number | null;
  readonly priorityReasons: readonly ReasonCode[];
}

export interface QueueRules {
  readonly now: number;
  /** За сколько минут до начала окна машину вызывают со стоянки (settings.callAheadMin). */
  readonly callAheadMin: number;
  readonly urgency: (materialId: string) => number;
  readonly fairness: FairnessParams;
  /** Ручной порядок диспетчера: id ждущих на стоянке сверху вниз (остальные — по правилам ИИ). */
  readonly manual?: readonly string[];
}

const waitingMin = (v: QueueVisit, now: number) => (v.arrivedAt === null ? 0 : Math.max(0, (now - v.arrivedAt) / MINUTE));

/** π = 1.0·ожидание + 30·U + 20·честное предупреждение − 10·молча опоздал (research 2.4, F2–F4). */
export function standbyPriority(v: QueueVisit, rules: QueueRules): number {
  const f = rules.fairness;
  const honest = v.earlyReport || v.priorityReasons.includes('breakdown');
  const lateSilent = v.standby && !v.earlyReport && v.delayReportedMin === null;
  return (
    f.piWait * waitingMin(v, rules.now) +
    f.piUrgency * rules.urgency(v.materialId) +
    f.piEarlyReport * (honest ? 1 : 0) +
    f.piLateSilent * (lateSilent ? 1 : 0)
  );
}

type Group = 'called' | 'manual' | 'aged' | 'in_window' | 'early' | 'gap';

function groupOf(v: QueueVisit, rules: QueueRules, manual: ReadonlyMap<string, number>): Group {
  if (v.status === 'called') return 'called';
  if (manual.has(v.id)) return 'manual';
  if (waitingMin(v, rules.now) >= rules.fairness.agingMin) return 'aged';
  if (v.standby || v.slotStart === null) return 'gap';
  return rules.now >= v.slotStart - rules.callAheadMin * MINUTE ? 'in_window' : 'early';
}

const GROUP_RANK: Readonly<Record<Group, number>> = { called: 0, manual: 1, aged: 2, in_window: 3, gap: 4, early: 5 };

/** Ручной порядок как «id → место»; учитывается только для ждущих на стоянке. */
export function manualRanks(manual: readonly string[] | undefined): ReadonlyMap<string, number> {
  return new Map((manual ?? []).map((id, i) => [id, i]));
}

/** Идентификаторы визитов в порядке въезда; учитываются только arrived и called. */
export function queueOrder(visits: readonly QueueVisit[], rules: QueueRules): string[] {
  const waiting = visits.filter((v) => v.status === 'arrived' || v.status === 'called');
  const manual = manualRanks(rules.manual);
  const group = new Map(waiting.map((v) => [v.id, groupOf(v, rules, manual)]));
  const urgent = (v: QueueVisit) => rules.urgency(v.materialId) >= rules.fairness.urgentU;
  return [...waiting]
    .sort((a, b) => {
      const ga = group.get(a.id)!;
      const gb = group.get(b.id)!;
      if (ga !== gb) return GROUP_RANK[ga] - GROUP_RANK[gb];
      switch (ga) {
        case 'called':
          return (a.calledAt ?? 0) - (b.calledAt ?? 0) || a.id.localeCompare(b.id);
        case 'manual':
          return manual.get(a.id)! - manual.get(b.id)!;
        case 'aged':
          return waitingMin(b, rules.now) - waitingMin(a, rules.now) || a.id.localeCompare(b.id);
        case 'in_window':
          return (
            a.slotStart! - b.slotStart! ||
            Number(urgent(b)) - Number(urgent(a)) ||
            (a.arrivedAt ?? 0) - (b.arrivedAt ?? 0) ||
            a.id.localeCompare(b.id)
          );
        case 'early':
          return a.slotStart! - b.slotStart! || (a.arrivedAt ?? 0) - (b.arrivedAt ?? 0) || a.id.localeCompare(b.id);
        case 'gap':
          return (
            standbyPriority(b, rules) - standbyPriority(a, rules) ||
            (a.arrivedAt ?? 0) - (b.arrivedAt ?? 0) ||
            a.id.localeCompare(b.id)
          );
      }
    })
    .map((v) => v.id);
}

/** Позиция в очереди (1 — следующий) для каждого ожидающего визита. */
export function queuePositions(visits: readonly QueueVisit[], rules: QueueRules): Map<string, number> {
  return new Map(queueOrder(visits, rules).map((id, i) => [id, i + 1]));
}
