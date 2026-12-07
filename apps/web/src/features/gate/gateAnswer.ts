/**
 * Главный ответ поста КПП: что охраннику делать прямо сейчас.
 *  - «Проверить» — есть чтение, по которому нужно решение охраны;
 *  - «Пропустить» / «Не пускать» — свежее чтение уже решено (камерой или охраной);
 *  - «Ждать» — у ворот никого: последнее чтение устарело.
 *
 * «Свежесть» считаем в реальных секундах: при ускоренном демо-времени (×10) машина
 * всё равно должна оставаться на экране столько, чтобы охранник успел её увидеть.
 */
import type { BarrierState, PlateReadDTO, VisitDTO } from '@tz/shared';
import { needsOperator, readOutcome, type GateAnswer } from './readMeta';

/** Сколько реальных секунд решённое чтение считается «машиной у ворот». */
export const FRESH_READ_REAL_MS = 20_000;

export interface GateAnswerInput {
  /** Чтение, которое ждёт решения охраны (см. useReadTracking). */
  pending: PlateReadDTO | null;
  lastRead: PlateReadDTO | null;
  barrier: BarrierState;
  plantNow: number;
  /** Скорость часов завода (×1 на настоящем заводе, ×10 на демо). */
  speed: number;
  /**
   * Машины в полосе уже нет (петля свободна, под стрелой пусто или препятствие — lane/gateSensors).
   * Тогда поднятая стрела больше не значит «машина ещё проезжает».
   */
  laneClear?: boolean;
}

export interface GateAnswerResult {
  answer: GateAnswer;
  /** Чтение, о котором ответ; для «Ждать» — последний проезд (может быть null). */
  read: PlateReadDTO | null;
}

/** Сколько реального времени прошло с чтения. */
export function realAgeMs(read: PlateReadDTO, plantNow: number, speed: number): number {
  return Math.max(0, plantNow - read.at) / Math.max(1, speed);
}

export function gateAnswer({
  pending,
  lastRead,
  barrier,
  plantNow,
  speed,
  laneClear = false,
}: GateAnswerInput): GateAnswerResult {
  if (pending) return { answer: 'check', read: pending };
  if (!lastRead) return { answer: 'wait', read: null };
  // Пока стрела поднята, машина ещё проезжает — ответ держим даже для «старого» чтения. Но если полоса уже
  // пуста (стрелу держит препятствие под ней), машина проехала: иначе камера и ответ «Пропустить» висели бы
  // на ней, пока не уберут препятствие.
  const passing = barrier !== 'closed' && !laneClear;
  const fresh = passing || realAgeMs(lastRead, plantNow, speed) <= FRESH_READ_REAL_MS;
  if (!fresh || needsOperator(lastRead)) return { answer: 'wait', read: lastRead };
  const outcome = readOutcome(lastRead);
  if (outcome === 'denied') return { answer: 'stop', read: lastRead };
  return { answer: 'pass', read: lastRead };
}

/**
 * Что писать под номером в карточке ответа:
 *  - 'details' — запись известна: водитель, груз, окно;
 *  - 'matched' — сервер сопоставил чтение с записью, но самой записи на экране ещё нет (экран открыли
 *    после проезда: машины уже нет среди ожидаемых). Подробности придут с ближайшим событием визита;
 *    до тех пор — нейтральное «Запись найдена», а не «Записи на этот номер нет» рядом с «Номер совпал
 *    с записью»;
 *  - 'none' — записи на этот номер правда нет.
 */
export type VisitLine = 'details' | 'matched' | 'none';

export function visitLine(read: Pick<PlateReadDTO, 'matchedVisitId'>, visit: VisitDTO | null): VisitLine {
  if (visit) return 'details';
  return read.matchedVisitId ? 'matched' : 'none';
}

/** Порядок «кого ждём»: вызванные — первыми, затем стоянка по очереди, затем по времени окна. */
export type ExpectedGroup = 'called' | 'arrived' | 'soon';

export function expectedGroup(visit: Pick<VisitDTO, 'status'>): ExpectedGroup {
  if (visit.status === 'called') return 'called';
  if (visit.status === 'arrived') return 'arrived';
  return 'soon';
}

/** Сколько вперёд охраннику интересны машины «в пути и по записи». */
export const SOON_HORIZON_MS = 60 * 60_000;

function expectedAt(visit: Pick<VisitDTO, 'slotStart' | 'eta'>): number | null {
  return visit.eta.at ?? visit.slotStart;
}

function sortKey(visit: VisitDTO): number {
  if (visit.status === 'called') return visit.times.calledAt ?? 0;
  if (visit.status === 'arrived') return visit.queuePosition ?? Number.MAX_SAFE_INTEGER;
  return expectedAt(visit) ?? Number.MAX_SAFE_INTEGER;
}

export interface ExpectedView {
  called: VisitDTO[];
  arrived: VisitDTO[];
  /** Приедут в ближайший час. */
  soon: VisitDTO[];
  /** Сколько ещё ожидается позже часа. */
  laterCount: number;
  /** Когда первая из «позже» (для пустого состояния: «следующая запись в 11:00»). */
  nextLaterAt: number | null;
}

/** Разложить ожидаемых по группам и отрезать тех, кто приедет позже чем через час. */
export function groupExpected(visits: readonly VisitDTO[], now: number): ExpectedView {
  const sorted = [...visits].sort((a, b) => sortKey(a) - sortKey(b));
  const view: ExpectedView = { called: [], arrived: [], soon: [], laterCount: 0, nextLaterAt: null };
  for (const visit of sorted) {
    const group = expectedGroup(visit);
    if (group !== 'soon') {
      view[group].push(visit);
      continue;
    }
    const at = expectedAt(visit);
    if (at === null || at <= now + SOON_HORIZON_MS) {
      view.soon.push(visit);
      continue;
    }
    view.laterCount += 1;
    view.nextLaterAt = view.nextLaterAt === null ? at : Math.min(view.nextLaterAt, at);
  }
  return view;
}
