/**
 * Маршрут машины по территории от текущего места до нового: только по проездам графа,
 * без срезов через здания.
 *
 * Как едет водитель: от места стоянки выезжает на ближайшую точку своего пути, едет по проездам
 * и, поравнявшись с целью (место, очередь, платформа), заезжает на неё. Поэтому:
 *  - начало: путь считается от «вершины отъезда» (где машина съехала с графа, когда вставала);
 *    машина вливается в него в ближайшей к себе точке;
 *  - конец: путь обрезается в точке, ближайшей к цели, и дальше — короткий заезд на место.
 * Вершина, перед которой машина съехала с графа, запоминается — от неё она поедет дальше.
 */
import type { LonLat } from '../geo/geodesy';
import { distanceM } from '../geo/geodesy';
import { makePolyline, projectOnPolyline } from '../geo/polyline';
import type { SiteRouter } from './router';

/** Где машина должна встать: точка, курс и вершина графа, к которой ведёт проезд. */
export interface SitePlace {
  readonly at: LonLat;
  readonly headingDeg: number;
  readonly node: string;
}

export interface PlannedPath {
  readonly points: readonly LonLat[];
  /** Вершина графа для каждой точки (null — точка вне вершин: место, точка съезда). */
  readonly nodes: readonly (string | null)[];
  /** Вершина, от которой машина поедет в следующий раз. */
  readonly restNode: string;
}

export interface PathStart {
  readonly at: LonLat;
  /** Вершина отъезда: машина вливается в путь от неё в ближайшей к себе точке. */
  readonly node: string | null;
  /** Машина уже едет к этой вершине: путь идёт прямо в неё, без поиска точки вливания. */
  readonly heading?: boolean;
  /** Точки, которые надо проехать до вершины (остаток текущего пути). */
  readonly lead?: readonly LonLat[];
}

interface Leg {
  readonly points: LonLat[];
  readonly nodes: (string | null)[];
}

const SAME_POINT_M = 0.5;

function push(leg: Leg, at: LonLat, node: string | null): void {
  const last = leg.points[leg.points.length - 1];
  if (last && distanceM(last, at) < SAME_POINT_M) {
    if (node !== null) leg.nodes[leg.nodes.length - 1] = node;
    return;
  }
  leg.points.push(at);
  leg.nodes.push(node);
}

/** Путь по вершинам nodes от start до места place (см. правила в шапке файла). */
function buildLeg(router: SiteRouter, start: PathStart, nodes: readonly string[], place: SitePlace) {
  const coords = nodes.map((id) => router.coord(id));
  const line = makePolyline(coords, true);
  const last = nodes[nodes.length - 1]!;
  const leg: Leg = { points: [], nodes: [] };
  push(leg, start.at, null);
  for (const p of start.lead ?? []) push(leg, p, null);

  let firstSegment = 0;
  if (start.heading || coords.length === 1) {
    push(leg, coords[0]!, nodes[0]!);
  } else {
    const join = projectOnPolyline(line, start.at);
    firstSegment = join.segment;
    push(leg, join.at, join.distance === 0 ? nodes[0]! : null);
  }

  let restNode = last;
  if (coords.length > 1) {
    const exit = projectOnPolyline(line, place.at, firstSegment);
    for (let i = firstSegment + 1; i <= exit.segment; i++) push(leg, coords[i]!, nodes[i]!);
    const atEnd = exit.distance >= line.length - 0.01;
    push(leg, exit.at, atEnd ? last : null);
    restNode = atEnd ? last : nodes[exit.segment]!;
  }
  push(leg, place.at, null);
  return { points: leg.points, nodes: leg.nodes, restNode, lengthM: makePolyline(leg.points).length };
}

/**
 * Путь от start до place. Если вершина отъезда неизвестна — машину «примагничиваем»
 * к ближайшему проезду и пробуем оба его конца.
 */
export function planSitePath(router: SiteRouter, start: PathStart, place: SitePlace): PlannedPath | null {
  const starts: { node: string; lead: readonly LonLat[]; heading: boolean }[] = [];
  if (start.node !== null && router.has(start.node)) {
    starts.push({ node: start.node, lead: start.lead ?? [], heading: start.heading === true });
  } else {
    const snap = router.snap(start.at);
    if (!snap) return null;
    starts.push({ node: snap.a, lead: [snap.at], heading: true }, { node: snap.b, lead: [snap.at], heading: true });
  }

  let best: ReturnType<typeof buildLeg> | null = null;
  for (const s of starts) {
    const nodes = router.path(s.node, place.node);
    if (!nodes) continue;
    const leg = buildLeg(router, { at: start.at, node: s.node, heading: s.heading, lead: s.lead }, nodes, place);
    if (!best || leg.lengthM < best.lengthM) best = leg;
  }
  return best && { points: best.points, nodes: best.nodes, restNode: best.restNode };
}

/** Путь по заданному списку вершин (выезд с территории): сначала к первой из них, потом по списку. */
export function planNodeRoute(router: SiteRouter, start: PathStart, route: readonly string[]): PlannedPath | null {
  const known = route.filter((id) => router.has(id));
  if (known.length === 0) return null;
  const first = known[0]!;
  const toFirst = planSitePath(router, start, { at: router.coord(first), headingDeg: 0, node: first });
  if (!toFirst) return null;
  const leg: Leg = { points: [...toFirst.points], nodes: [...toFirst.nodes] };
  for (let i = 1; i < known.length; i++) {
    const hop = router.path(known[i - 1]!, known[i]!);
    if (!hop) return null;
    for (const id of hop.slice(1)) push(leg, router.coord(id), id);
  }
  return { points: leg.points, nodes: leg.nodes, restNode: known[known.length - 1]! };
}
