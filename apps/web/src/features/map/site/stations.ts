/**
 * Где физически стоит машина на территории — по статусу рейса и живым данным весов.
 * Чистая функция (кроме устойчивой раздачи мест — она передаётся явно), проверяется тестами.
 *
 *   arrived                 → своё машино-место на буферной стоянке (место за рейсом закреплено);
 *   called                  → очередь своей полосы КПП (по записи / без записи), за машинами у шлагбаума;
 *   at_gate                 → у шлагбаума (первые ~45 с), затем очередь к своим весам;
 *                             платформа — если весы показывают эту машину и вес на них;
 *   weigh_in                → платформа (пока весы под машиной), затем место разгрузки или очередь к нему;
 *   processing              → место разгрузки/погрузки (первый по времени), остальные — в очереди;
 *                             вызван на второе взвешивание — у съезда с весов или на платформе;
 *   weigh_out               → платформа, затем у выезда;
 *   hold                    → площадка проверки;
 *   completed               → выезжает по пути выезда и исчезает.
 */
import { type GateLane, type ScaleStateDTO, type SiteDTO, type SiteSpot, type VisitDTO } from '@tz/shared';
import { bearingDeg, distanceM, lerpLonLat, normalizeDeg, offsetLonLat, type LonLat } from '../geo/geodesy';
import type { SitePlace } from './paths';

export type StationKind =
  | 'parking'
  | 'gate_queue'
  | 'scale_queue'
  | 'platform'
  | 'bay'
  | 'bay_queue'
  | 'exit_wait'
  | 'hold';

export interface Station extends SitePlace {
  /** Устойчивый ключ места: смена ключа = машина переезжает. */
  readonly key: string;
  readonly kind: StationKind;
  /** Номер машино-места 1…60 (стоянка), полоса КПП, весы, место разгрузки, номер в очереди. */
  readonly stall?: number;
  readonly lane?: Exclude<GateLane, 'exit'>;
  readonly scaleId?: string;
  readonly bayId?: string;
  /** 0 — первая в очереди. */
  readonly queueIndex?: number;
}

export interface StationInput {
  readonly site: Pick<SiteDTO, 'slots' | 'graph'>;
  readonly visits: readonly VisitDTO[];
  readonly scales: Readonly<Record<string, ScaleStateDTO | undefined>>;
  /** Точка разгрузки/погрузки материала (из справочника), если у рейса своей нет. */
  readonly materialPoint: (materialId: string) => string | null;
  readonly now: number;
  /** Закреплённые машино-места (visitId → индекс места) с прошлого расчёта. */
  readonly stalls: ReadonlyMap<string, number>;
  /** Закреплённые места на площадке проверки. */
  readonly holdSpots: ReadonlyMap<string, number>;
}

export interface StationResult {
  readonly stations: ReadonlyMap<string, Station>;
  /** Новые закрепления мест — передать в следующий расчёт. */
  readonly stalls: ReadonlyMap<string, number>;
  readonly holdSpots: ReadonlyMap<string, number>;
}

/** Сколько после шлагбаума машина ещё стоит у него (камера, шлагбаум, проезд). */
export const AT_BARRIER_MS = 45_000;
/** Вес на платформе больше этого — машина на весах (пустые весы «гуляют» на десятки кг). */
export const ON_PLATFORM_KG = 500;
/** Шаг очереди (длина машины с промежутком), м. */
const QUEUE_STEP_M = 20;

// ───────────────────────────── Устойчивая раздача мест ─────────────────────────────

/**
 * Места закрепляются за рейсом: пока машина стоит, её место не меняется, а новые машины
 * получают первое свободное. Порядок новых — по order (кто раньше приехал).
 */
export function allocateSpots(prev: ReadonlyMap<string, number>, ids: readonly string[], capacity: number): Map<string, number> {
  const next = new Map<string, number>();
  const taken = new Set<number>();
  for (const id of ids) {
    const kept = prev.get(id);
    if (kept !== undefined && kept < capacity && !taken.has(kept)) {
      next.set(id, kept);
      taken.add(kept);
    }
  }
  let cursor = 0;
  for (const id of ids) {
    if (next.has(id)) continue;
    while (cursor < capacity && taken.has(cursor)) cursor++;
    // Мест не хватило — ставим поверх последних (лучше, чем потерять машину с карты).
    const index = cursor < capacity ? cursor : (next.size % Math.max(1, capacity));
    next.set(id, index);
    taken.add(index);
  }
  return next;
}

/** Очередь длиннее размеченных мест — продолжаем её назад тем же шагом. */
export function queueSpot(spots: readonly SiteSpot[], index: number): SiteSpot | null {
  const direct = spots[index];
  if (direct) return direct;
  const last = spots[spots.length - 1];
  if (!last) return null;
  const prev = spots[spots.length - 2];
  const back = prev ? bearingDeg(prev.at, last.at) : normalizeDeg(last.headingDeg + 180);
  const step = prev ? Math.max(8, distanceM(prev.at, last.at)) : QUEUE_STEP_M;
  return { at: offsetLonLat(last.at, back, step * (index - spots.length + 1)), headingDeg: last.headingDeg };
}

// ───────────────────────────── Справочные места ─────────────────────────────

function nodeCoord(site: StationInput['site'], id: string): LonLat | null {
  return site.graph.nodes.find((n) => n.id === id)?.at ?? null;
}

/** У выезда после второго взвешивания: перед шлагбаумом выезда. */
function exitWaitSpot(site: StationInput['site']): SiteSpot | null {
  const first = site.slots.exitPath[0];
  const second = site.slots.exitPath[1];
  if (!first || !second) return null;
  const a = nodeCoord(site, first);
  const b = nodeCoord(site, second);
  if (!a || !b) return null;
  return { at: lerpLonLat(a, b, 0.25), headingDeg: bearingDeg(a, b) };
}

// ───────────────────────────── Расчёт ─────────────────────────────

const laneOf = (visit: VisitDTO): Exclude<GateLane, 'exit'> => (visit.channel === 'walk_in' ? 'walk_in' : 'booked');

function byTime(get: (v: VisitDTO) => number | null) {
  return (a: VisitDTO, b: VisitDTO) =>
    (get(a) ?? Number.MAX_SAFE_INTEGER) - (get(b) ?? Number.MAX_SAFE_INTEGER) || a.id.localeCompare(b.id);
}

function onPlatform(visit: VisitDTO, scales: StationInput['scales']): string | null {
  for (const [id, scale] of Object.entries(scales)) {
    if (scale && scale.visitId === visit.id && scale.kg >= ON_PLATFORM_KG) return id;
  }
  return null;
}

/** Весы, на которые машина едет: назначенные рейсу, иначе те, что ждут именно её, иначе первые. */
function scaleOf(visit: VisitDTO, input: StationInput): string | null {
  if (visit.weighbridgeId && input.site.slots.scales[visit.weighbridgeId]) return visit.weighbridgeId;
  const waiting = Object.values(input.scales).find((s) => s?.visitId === visit.id);
  if (waiting && input.site.slots.scales[waiting.id]) return waiting.id;
  return Object.keys(input.site.slots.scales)[0] ?? null;
}

function bayOf(visit: VisitDTO, input: StationInput): string | null {
  const bays = input.site.slots.bays;
  if (visit.pointId && bays[visit.pointId]) return visit.pointId;
  const fallback = input.materialPoint(visit.materialId);
  return fallback && bays[fallback] ? fallback : null;
}

export function computeStations(input: StationInput): StationResult {
  const { site, visits, scales, now } = input;
  const slots = site.slots;
  const stations = new Map<string, Station>();
  const put = (visit: VisitDTO, station: Station | null) => {
    if (station) stations.set(visit.id, station);
  };
  const place = (key: string, kind: StationKind, spot: SiteSpot, node: string, extra: Partial<Station> = {}): Station => ({
    key,
    kind,
    at: spot.at,
    headingDeg: spot.headingDeg,
    node,
    ...extra,
  });

  // ── Стоянка ──
  const parked = visits.filter((v) => v.status === 'arrived').sort(byTime((v) => v.times.arrivedAt));
  // Вызванные, которым не хватило места в очереди КПП, остаются на своём месте — держим его за ними.
  const called = visits.filter((v) => v.status === 'called').sort(byTime((v) => v.times.calledAt));
  const stallHolders = [...parked, ...called];
  // Место закрепил сервер (VisitDTO.parkingStall) — машина стоит там же, где её место видит водитель;
  // такие машины раздаём первыми, чтобы их место не занял кто-то по старой памяти карты.
  const serverStall = (v: VisitDTO) =>
    v.parkingStall != null && v.parkingStall >= 1 && v.parkingStall <= slots.parking.length ? v.parkingStall - 1 : null;
  const known = new Map(input.stalls);
  for (const v of stallHolders) {
    const index = serverStall(v);
    if (index !== null) known.set(v.id, index);
  }
  const holderOrder = [...stallHolders.filter((v) => serverStall(v) !== null), ...stallHolders.filter((v) => serverStall(v) === null)];
  const stalls = allocateSpots(known, holderOrder.map((v) => v.id), slots.parking.length);
  const stallStation = (visit: VisitDTO): Station | null => {
    const index = stalls.get(visit.id);
    const stall = index === undefined ? undefined : slots.parking[index];
    return stall ? place(`stall:${stall.id}`, 'parking', stall, stall.node, { stall: index! + 1 }) : null;
  };
  for (const visit of parked) put(visit, stallStation(visit));

  // ── КПП: у шлагбаума — только что проехавшие камеру, за ними — вызванные ──
  const atGate = visits.filter((v) => v.status === 'at_gate');
  // Без отметки проезда (машину без записи ещё не пустили) — тоже у шлагбаума.
  const atBarrier = atGate.filter(
    (v) => onPlatform(v, scales) === null && (v.times.gateInAt === null || now - v.times.gateInAt < AT_BARRIER_MS),
  );
  for (const lane of ['booked', 'walk_in'] as const) {
    const spots = slots.gateQueue[lane];
    const node = slots.gateNodes[lane];
    const queue = [
      ...atBarrier.filter((v) => laneOf(v) === lane).sort(byTime((v) => v.times.gateInAt)),
      ...called.filter((v) => laneOf(v) === lane),
    ];
    queue.forEach((visit, index) => {
      // Вызванные дальше размеченной очереди ждут на своём месте стоянки.
      if (visit.status === 'called' && index >= spots.length) {
        put(visit, stallStation(visit));
        return;
      }
      const spot = queueSpot(spots, index);
      if (spot) put(visit, place(`gate:${lane}:${index}`, 'gate_queue', spot, node, { lane, queueIndex: index }));
    });
  }

  // ── Весы: платформа и очередь к ней (первое взвешивание) ──
  const insideToScale = atGate.filter((v) => !atBarrier.includes(v));
  const firstWeighing = visits.filter((v) => v.status === 'weigh_in' && onPlatform(v, scales) !== null);
  for (const visit of [...insideToScale, ...firstWeighing]) {
    const platformId = onPlatform(visit, scales);
    const scale = platformId ? slots.scales[platformId] : undefined;
    if (platformId && scale) {
      put(visit, place(`platform:${platformId}`, 'platform', scale.platform, scale.westNode, { scaleId: platformId }));
    }
  }
  for (const [scaleId, scale] of Object.entries(slots.scales)) {
    const queue = insideToScale
      .filter((v) => !stations.has(v.id) && scaleOf(v, input) === scaleId)
      .sort(byTime((v) => v.times.gateInAt));
    queue.forEach((visit, index) => {
      const spot = queueSpot(scale.queue, index);
      if (spot) put(visit, place(`scaleq:${scaleId}:${index}`, 'scale_queue', spot, scale.westNode, { scaleId, queueIndex: index }));
    });
  }

  // ── Второе взвешивание: машина заехала на платформу с востока (от мест разгрузки) ──
  // Очередь весов сервер не отдаёт (в ней и машины, ещё стоящие под разгрузкой), поэтому верим только весу.
  for (const visit of visits) {
    if (visit.status !== 'processing' && visit.status !== 'weigh_out') continue;
    const platformId = onPlatform(visit, scales);
    const scale = platformId ? slots.scales[platformId] : undefined;
    if (!platformId || !scale) continue;
    const reversed = { at: scale.platform.at, headingDeg: normalizeDeg(scale.platform.headingDeg + 180) };
    put(visit, place(`platform:${platformId}`, 'platform', reversed, scale.eastNode, { scaleId: platformId }));
  }

  // ── Места разгрузки/погрузки: первый — на месте, остальные — в очереди ──
  const toBays = visits.filter(
    (v) => !stations.has(v.id) && (v.status === 'processing' || (v.status === 'weigh_in' && onPlatform(v, scales) === null)),
  );
  const bayGroups = new Map<string, VisitDTO[]>();
  for (const visit of toBays) {
    const bayId = bayOf(visit, input);
    if (bayId) bayGroups.set(bayId, [...(bayGroups.get(bayId) ?? []), visit]);
  }
  for (const [bayId, group] of bayGroups) {
    const bay = slots.bays[bayId]!;
    const ordered = [
      ...group.filter((v) => v.status === 'processing').sort(byTime((v) => v.times.processingAt)),
      ...group.filter((v) => v.status === 'weigh_in').sort(byTime((v) => v.times.weigh1At)),
    ];
    ordered.forEach((visit, index) => {
      if (index === 0) {
        put(visit, place(`bay:${bayId}`, 'bay', bay.spot, bay.node, { bayId }));
        return;
      }
      const spot = queueSpot(bay.queue, index - 1);
      if (spot) put(visit, place(`bayq:${bayId}:${index - 1}`, 'bay_queue', spot, bay.node, { bayId, queueIndex: index - 1 }));
    });
  }

  // ── После второго взвешивания — у выезда ──
  const exitSpot = exitWaitSpot(site);
  const exitNode = slots.exitPath[0];
  visits
    .filter((v) => v.status === 'weigh_out' && !stations.has(v.id))
    .sort(byTime((v) => v.times.weigh2At))
    .forEach((visit, index) => {
      if (!exitSpot || !exitNode) return;
      const spot = index === 0 ? exitSpot : { ...exitSpot, at: offsetLonLat(exitSpot.at, normalizeDeg(exitSpot.headingDeg + 180), index * QUEUE_STEP_M) };
      put(visit, place(`exit:${index}`, 'exit_wait', spot, exitNode, { queueIndex: index }));
    });

  // ── Площадка проверки ──
  const held = visits.filter((v) => v.status === 'hold').sort((a, b) => a.id.localeCompare(b.id));
  const holdSpots = allocateSpots(input.holdSpots, held.map((v) => v.id), Number.MAX_SAFE_INTEGER);
  for (const visit of held) {
    const index = holdSpots.get(visit.id)!;
    const spot = queueSpot(slots.hold.spots, index);
    if (spot) put(visit, place(`hold:${index}`, 'hold', spot, slots.hold.node, { queueIndex: index }));
  }

  return { stations, stalls, holdSpots };
}
