/**
 * Проезды по территории: кратчайший путь по графу site.graph (Дейкстра по метрам).
 *
 * Граф в контракте двусторонний, но через шлагбаумы машины ездят только в одну сторону:
 * въездные полосы — внутрь, полоса выезда — наружу. Иначе «кратчайший» путь к весам №2
 * лёг бы через полосу выезда навстречу потоку. Направление ребра у шлагбаума определяем
 * по удалённости соседей от съезда с трассы: ближний — «снаружи».
 */
import type { SiteDTO } from '@tz/shared';
import { distanceM, projectOnSegment, type LonLat } from '../geo/geodesy';

interface Arc {
  readonly to: string;
  readonly lengthM: number;
}

export interface EdgeSnap {
  readonly a: string;
  readonly b: string;
  /** Ближайшая точка ребра a–b. */
  readonly at: LonLat;
  /** Доля ребра от a. */
  readonly t: number;
  readonly distanceM: number;
}

export class SiteRouter {
  private readonly coords = new Map<string, LonLat>();
  private readonly arcs = new Map<string, Arc[]>();
  private readonly edges: ReadonlyArray<readonly [string, string]>;
  private readonly cache = new Map<string, readonly string[] | null>();

  constructor(site: Pick<SiteDTO, 'graph' | 'slots'>) {
    for (const node of site.graph.nodes) {
      this.coords.set(node.id, node.at);
      this.arcs.set(node.id, []);
    }
    this.edges = site.graph.edges.filter(([a, b]) => this.coords.has(a) && this.coords.has(b));
    const oneWay = barrierDirections(site, this.coords);
    for (const [a, b] of this.edges) {
      const lengthM = distanceM(this.coords.get(a)!, this.coords.get(b)!);
      const forced = oneWay.get(edgeKey(a, b));
      if (!forced || forced === a) this.arcs.get(a)!.push({ to: b, lengthM });
      if (!forced || forced === b) this.arcs.get(b)!.push({ to: a, lengthM });
    }
  }

  has(id: string): boolean {
    return this.coords.has(id);
  }

  coord(id: string): LonLat {
    const at = this.coords.get(id);
    if (!at) throw new Error(`Нет вершины графа проездов: ${id}`);
    return at;
  }

  /** Вершины пути from → to (включая обе) или null, если проезда нет. */
  path(from: string, to: string): readonly string[] | null {
    if (!this.coords.has(from) || !this.coords.has(to)) return null;
    if (from === to) return [from];
    const key = `${from}>${to}`;
    const cached = this.cache.get(key);
    if (cached !== undefined) return cached;
    const result = this.dijkstra(from, to);
    this.cache.set(key, result);
    return result;
  }

  /** Длина пути по вершинам, м. */
  lengthOf(nodes: readonly string[]): number {
    let total = 0;
    for (let i = 1; i < nodes.length; i++) total += distanceM(this.coord(nodes[i - 1]!), this.coord(nodes[i]!));
    return total;
  }

  /** Ближайшее к точке ребро графа (для машины, оказавшейся вне вершин). */
  snap(p: LonLat): EdgeSnap | null {
    let best: EdgeSnap | null = null;
    for (const [a, b] of this.edges) {
      const proj = projectOnSegment(p, this.coord(a), this.coord(b));
      if (!best || proj.distanceM < best.distanceM) best = { a, b, at: proj.at, t: proj.t, distanceM: proj.distanceM };
    }
    return best;
  }

  private dijkstra(from: string, to: string): readonly string[] | null {
    // Узлов ~150: простая очередь на массиве быстрее и понятнее двоичной кучи.
    const dist = new Map<string, number>([[from, 0]]);
    const prev = new Map<string, string>();
    const done = new Set<string>();
    const open = new Set<string>([from]);
    while (open.size > 0) {
      let current: string | null = null;
      let best = Number.POSITIVE_INFINITY;
      for (const id of open) {
        const d = dist.get(id)!;
        if (d < best) {
          best = d;
          current = id;
        }
      }
      if (current === null) break;
      if (current === to) break;
      open.delete(current);
      done.add(current);
      for (const arc of this.arcs.get(current) ?? []) {
        if (done.has(arc.to)) continue;
        const candidate = best + arc.lengthM;
        if (candidate < (dist.get(arc.to) ?? Number.POSITIVE_INFINITY)) {
          dist.set(arc.to, candidate);
          prev.set(arc.to, current);
          open.add(arc.to);
        }
      }
    }
    if (!dist.has(to)) return null;
    const nodes = [to];
    let cursor = to;
    while (cursor !== from) {
      const p = prev.get(cursor);
      if (p === undefined) return null;
      nodes.push(p);
      cursor = p;
    }
    return nodes.reverse();
  }
}

function edgeKey(a: string, b: string): string {
  return a < b ? `${a}|${b}` : `${b}|${a}`;
}

/**
 * Рёбра у шлагбаумов → вершина, ИЗ которой по ним можно ехать.
 * Въезд: снаружи (ближе к трассе) → шлагбаум → внутрь. Выезд: изнутри → шлагбаум → наружу.
 */
function barrierDirections(site: Pick<SiteDTO, 'graph' | 'slots'>, coords: ReadonlyMap<string, LonLat>): Map<string, string> {
  const result = new Map<string, string>();
  const junction = coords.get(site.slots.junctionNode);
  if (!junction) return result;
  const nearness = (id: string) => distanceM(coords.get(id)!, junction);
  const neighbours = (gate: string) =>
    site.graph.edges.flatMap(([a, b]) => (a === gate ? [b] : b === gate ? [a] : [])).filter((id) => coords.has(id));

  const lanes = [
    { gate: site.slots.gateNodes.booked, inbound: true },
    { gate: site.slots.gateNodes.walk_in, inbound: true },
    { gate: site.slots.gateNodes.exit, inbound: false },
  ];
  for (const { gate, inbound } of lanes) {
    if (!coords.has(gate)) continue;
    for (const other of neighbours(gate)) {
      const outside = nearness(other) < nearness(gate);
      // Въезд: с внешнего соседа на шлагбаум и со шлагбаума на внутреннего. Выезд — наоборот.
      const fromNode = inbound === outside ? other : gate;
      result.set(edgeKey(gate, other), fromNode);
    }
  }
  return result;
}
