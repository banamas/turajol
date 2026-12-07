/**
 * Время на заводе по этапам (docs/research/algorithms.md §6, «Turnaround on site»):
 * медиана по завершённым рейсам — медиана устойчива к одной застрявшей машине, среднее — нет.
 */
import { MINUTE, type VisitDTO } from '@tz/shared';

export const TURNAROUND_STAGES = ['parking', 'gateToScale', 'toPoint', 'processing', 'scaleToExit'] as const;
export type TurnaroundStage = (typeof TURNAROUND_STAGES)[number];

type Times = VisitDTO['times'];

/** Границы этапа: от какой отметки до какой. */
const STAGE_BOUNDS: Readonly<Record<TurnaroundStage, readonly [keyof Times, keyof Times]>> = {
  parking: ['arrivedAt', 'gateInAt'],
  gateToScale: ['gateInAt', 'weigh1At'],
  toPoint: ['weigh1At', 'processingAt'],
  processing: ['processingAt', 'weigh2At'],
  scaleToExit: ['weigh2At', 'gateOutAt'],
};

export interface StageSummary {
  stage: TurnaroundStage;
  /** Медиана длительности этапа, мин; null — нет данных. */
  medianMin: number | null;
}

export interface TurnaroundSummary {
  stages: StageSummary[];
  /** Медиана полного времени на территории (КПП → выезд), мин. */
  onSiteMedianMin: number | null;
  trips: number;
}

export function median(values: readonly number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
}

function durationMin(times: Times, from: keyof Times, to: keyof Times): number | null {
  const start = times[from];
  const end = times[to];
  return start !== null && end !== null && end >= start ? (end - start) / MINUTE : null;
}

export function summarizeTurnaround(visits: readonly VisitDTO[]): TurnaroundSummary {
  const completed = visits.filter((visit) => visit.status === 'completed' && visit.times.gateOutAt !== null);
  const stages = TURNAROUND_STAGES.map((stage) => {
    const [from, to] = STAGE_BOUNDS[stage];
    const durations = completed
      .map((visit) => durationMin(visit.times, from, to))
      .filter((d): d is number => d !== null);
    return { stage, medianMin: median(durations) };
  });
  const onSite = completed
    .map((visit) => durationMin(visit.times, 'gateInAt', 'gateOutAt'))
    .filter((d): d is number => d !== null);
  return { stages, onSiteMedianMin: median(onSite), trips: completed.length };
}
