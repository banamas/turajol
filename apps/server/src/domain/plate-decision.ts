/**
 * Решение по прочитанному госномеру на КПП (research 5.1).
 *
 *  | условие                                                                   | решение    |
 *  | точное совпадение, уверенность ≥ 0.85, ≥ 3/5 кадров, окно действует,      | auto_open  |
 *  |   машины с этим номером нет на территории                                 |            |
 *  | расстояние ≤ 1.0, кандидат единственный (второй ≥ лучший + 1.5),          | confirm    |
 *  |   уверенность ≥ 0.70                                                      | (1 касание)|
 *  | иначе                                                                     | manual     |
 *
 * Расстояние — взвешенный Левенштейн: замена «похожих» символов (O/0, I/1, B/8, S/5, Z/2, G/6, D/0)
 * стоит 0.3, остальные правки — 1. Сначала сырой результат OCR исправляется по шаблонам форматов.
 */
import type { PlateDecision, VisitStatus } from '@tz/shared';
import { correctPlateOcr, levenshtein, MINUTE, normalizePlate } from '@tz/shared';
import { DEFAULT_PARAMS, type PlateParams } from './params';

const CONFUSABLE_PAIRS: readonly (readonly [string, string])[] = [
  ['O', '0'],
  ['I', '1'],
  ['B', '8'],
  ['S', '5'],
  ['Z', '2'],
  ['G', '6'],
  ['D', '0'],
];

function isConfusable(a: string, b: string): boolean {
  return CONFUSABLE_PAIRS.some(([x, y]) => (a === x && b === y) || (a === y && b === x));
}

/** Взвешенное расстояние Левенштейна между нормализованными номерами. */
export function weightedPlateDistance(
  a: string,
  b: string,
  confusableCost: number = DEFAULT_PARAMS.plates.confusableCost,
): number {
  const s = normalizePlate(a);
  const t = normalizePlate(b);
  if (s === t) return 0;
  let prev = Array.from({ length: t.length + 1 }, (_, j) => j);
  for (let i = 1; i <= s.length; i++) {
    const cur = [i];
    for (let j = 1; j <= t.length; j++) {
      const ci = s[i - 1]!;
      const cj = t[j - 1]!;
      const sub = ci === cj ? 0 : isConfusable(ci, cj) ? confusableCost : 1;
      cur.push(Math.min(prev[j]! + 1, cur[j - 1]! + 1, prev[j - 1]! + sub));
    }
    prev = cur;
  }
  return prev[t.length]!;
}

/** Визит, который может подъехать к КПП. */
export interface ExpectedVisit {
  readonly visitId: string;
  readonly plate: string;
  readonly status: VisitStatus;
  readonly slotStart: number | null;
  readonly slotEnd: number | null;
  readonly standby: boolean;
}

export interface PlateDecisionInput {
  readonly raw: string;
  /** Уверенность распознавания 0..1. */
  readonly confidence: number;
  readonly now: number;
  /** Все ещё не въехавшие визиты; окно ожидания отфильтруется здесь. */
  readonly expected: readonly ExpectedVisit[];
  /** Номера машин, которые сейчас числятся на территории. */
  readonly onSitePlates: readonly string[];
  readonly earlyToleranceMin: number;
  readonly graceMin: number;
  /** Сколько из последних 5 кадров дали этот номер; null — камера отдаёт итоговое чтение. */
  readonly votes?: number | null;
}

export type PlateDecisionReason =
  | 'match'
  | 'fuzzy_match'
  | 'no_booking'
  | 'low_confidence'
  | 'too_early'
  | 'too_late'
  | 'ambiguous'
  | 'already_on_site';

export interface PlateDecisionResult {
  /** Номер после исправления по формату. */
  readonly plate: string;
  readonly formatValid: boolean;
  readonly decision: PlateDecision;
  readonly reason: PlateDecisionReason;
  readonly visitId: string | null;
  readonly matchedPlate: string | null;
  /** Взвешенное расстояние до найденного номера. */
  readonly distance: number | null;
  /** Обычное (целое) расстояние Левенштейна — для PlateReadDTO.distance. */
  readonly editDistance: number | null;
}

const PRE_GATE: readonly VisitStatus[] = ['booked', 'en_route', 'arrived', 'called'];

/** Ожидаемые машины: окно в [now − 2 ч, now + 3 ч], а также вызванные и машины в режиме ожидания. */
export function expectedAtGate(
  visits: readonly ExpectedVisit[],
  now: number,
  p: PlateParams = DEFAULT_PARAMS.plates,
): ExpectedVisit[] {
  return visits.filter(
    (v) =>
      PRE_GATE.includes(v.status) &&
      (v.status === 'called' ||
        v.standby ||
        (v.slotStart !== null &&
          v.slotStart >= now - p.expectedBeforeMs &&
          v.slotStart <= now + p.expectedAfterMs)),
  );
}

type WindowCheck = 'ok' | 'too_early' | 'too_late';

/** Можно ли пропустить без вопросов: вызвана, либо в окне [начало − ранний допуск, конец + льгота]. */
function windowCheck(v: ExpectedVisit, input: PlateDecisionInput): WindowCheck {
  if (v.status === 'called') return 'ok';
  // Машина в режиме ожидания приехала позже льготы (F3): въезд только по вызову.
  if (v.standby || v.slotStart === null || v.slotEnd === null) return 'too_late';
  if (input.now < v.slotStart - input.earlyToleranceMin * MINUTE) return 'too_early';
  if (input.now > v.slotEnd + input.graceMin * MINUTE) return 'too_late';
  return 'ok';
}

export function decidePlate(
  input: PlateDecisionInput,
  p: PlateParams = DEFAULT_PARAMS.plates,
): PlateDecisionResult {
  const corrected = correctPlateOcr(input.raw);
  const plate = corrected.plate;
  const base = { plate, formatValid: corrected.format !== null };
  const none = { visitId: null, matchedPlate: null, distance: null, editDistance: null };

  if (input.onSitePlates.some((onSite) => normalizePlate(onSite) === plate)) {
    return { ...base, ...none, decision: 'manual', reason: 'already_on_site' };
  }

  // У одной машины может быть несколько записей за день — берём ту, чьё окно ближе к текущему моменту.
  const proximity = (v: ExpectedVisit) =>
    v.slotStart === null ? Number.POSITIVE_INFINITY : Math.abs(v.slotStart - input.now);
  const ranked = expectedAtGate(input.expected, input.now, p)
    .map((v) => ({
      v,
      plate: normalizePlate(v.plate),
      distance: weightedPlateDistance(plate, v.plate, p.confusableCost),
    }))
    .sort(
      (a, b) =>
        a.distance - b.distance ||
        Number(b.v.status === 'called') - Number(a.v.status === 'called') ||
        proximity(a.v) - proximity(b.v) ||
        a.v.visitId.localeCompare(b.v.visitId),
    );
  const best = ranked[0];
  if (!best || best.distance > p.confirmMaxDistance) {
    return {
      ...base,
      ...none,
      decision: 'manual',
      reason: input.confidence < p.confirmConfidence ? 'low_confidence' : 'no_booking',
    };
  }
  const runnerUp = ranked.find((r) => r.plate !== best.plate);
  const matched = {
    visitId: best.v.visitId,
    matchedPlate: best.plate,
    distance: best.distance,
    editDistance: levenshtein(plate, best.plate),
  };

  if (runnerUp && runnerUp.distance < best.distance + p.ambiguityGap) {
    return { ...base, ...none, decision: 'manual', reason: 'ambiguous' };
  }
  if (input.confidence < p.confirmConfidence) {
    return { ...base, ...matched, decision: 'manual', reason: 'low_confidence' };
  }

  const window = windowCheck(best.v, input);
  const votesOk = input.votes == null || input.votes >= p.minVotes;
  const exact = best.distance === 0;
  if (exact && window === 'ok' && votesOk && input.confidence >= p.autoOpenConfidence) {
    return { ...base, ...matched, decision: 'auto_open', reason: 'match' };
  }
  const reason: PlateDecisionReason = window !== 'ok' ? window : !exact ? 'fuzzy_match' : 'low_confidence';
  return { ...base, ...matched, decision: 'confirm', reason };
}
