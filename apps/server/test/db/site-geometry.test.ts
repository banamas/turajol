/**
 * Геометрия демо-площадки «как на земле»: ни одно здание, силос или склад навалом не стоит на
 * дороге, полосе или пути машин (рёбрах графа, которые карта рисует асфальтом), операторская весов —
 * на островке между полосами весов, а каждая весовая проезжается по графу: въезд с запада, платформа,
 * съезд на восток — и достижима от съезда с трассы.
 *
 * Считаем в локальных метрах площадки (toLocalMeters), а не в градусах.
 */
import { describe, expect, it } from 'vitest';
import type { LonLat, SiteFeature, SiteFeatureKind } from '@tz/shared';
import { demoSite, toLocalMeters, toLonLat } from '../../src/db/seed/site/layout';

type Pt = readonly [number, number];
type Segment = readonly [Pt, Pt];

const site = demoSite();
/** Что стоит на земле и мешает проезду. */
const SOLID_KINDS: readonly SiteFeatureKind[] = ['building', 'silo', 'stack', 'stockpile', 'gatehouse'];
const ROAD_KINDS: readonly SiteFeatureKind[] = ['road', 'access_road', 'lane'];
/** Половина ширины проезда, которым карта рисует рёбра графа (DRIVEWAY_WIDTH_M = 5,5 м на клиенте). */
const DRIVEWAY_HALF_WIDTH_M = 2.75;

const local = (p: LonLat): Pt => toLocalMeters(p);

function ringOf(f: SiteFeature): Pt[] {
  if (f.geometry.type !== 'Polygon') throw new Error(`${f.id} is not a polygon`);
  return f.geometry.coordinates[0]!.map(local);
}

function pathOf(f: SiteFeature): Pt[] {
  if (f.geometry.type !== 'LineString') throw new Error(`${f.id} is not a line`);
  return f.geometry.coordinates.map(local);
}

function segmentsOf(points: readonly Pt[]): Segment[] {
  return points.slice(1).map((p, i) => [points[i]!, p] as const);
}

function pointSegmentDistance(p: Pt, [a, b]: Segment): number {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const len2 = dx * dx + dy * dy;
  const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / len2));
  return Math.hypot(p[0] - (a[0] + t * dx), p[1] - (a[1] + t * dy));
}

function cross(o: Pt, a: Pt, b: Pt): number {
  return (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
}

function segmentsCross([a, b]: Segment, [c, d]: Segment): boolean {
  return cross(a, b, c) * cross(a, b, d) < 0 && cross(c, d, a) * cross(c, d, b) < 0;
}

function segmentDistance(s: Segment, q: Segment): number {
  if (segmentsCross(s, q)) return 0;
  return Math.min(
    pointSegmentDistance(s[0], q),
    pointSegmentDistance(s[1], q),
    pointSegmentDistance(q[0], s),
    pointSegmentDistance(q[1], s),
  );
}

function insideRing(p: Pt, ring: readonly Pt[]): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const a = ring[i]!;
    const b = ring[j]!;
    if (a[1] > p[1] !== b[1] > p[1] && p[0] < ((b[0] - a[0]) * (p[1] - a[1])) / (b[1] - a[1]) + a[0]) inside = !inside;
  }
  return inside;
}

/** Расстояние от отрезка до многоугольника (0 — пересекает или внутри). */
function segmentPolygonDistance(s: Segment, ring: readonly Pt[]): number {
  if (insideRing(s[0], ring) || insideRing(s[1], ring)) return 0;
  return Math.min(...segmentsOf(ring).map((edge) => segmentDistance(s, edge)));
}

function polylinePolygonDistance(path: readonly Pt[], ring: readonly Pt[]): number {
  return Math.min(...segmentsOf(path).map((s) => segmentPolygonDistance(s, ring)));
}

const ofKind = (...kinds: readonly SiteFeatureKind[]) => site.features.filter((f) => kinds.includes(f.properties.kind));
const solids = ofKind(...SOLID_KINDS).map((f) => ({ id: f.id, ring: ringOf(f) }));
const nodeAt = new Map(site.graph.nodes.map((n) => [n.id, local(n.at)]));
const graphEdges = site.graph.edges.map(([a, b]) => ({ id: `${a}–${b}`, segment: [nodeAt.get(a)!, nodeAt.get(b)!] as Segment }));

function adjacency(): Map<string, string[]> {
  const map = new Map<string, string[]>();
  for (const [a, b] of site.graph.edges) {
    map.set(a, [...(map.get(a) ?? []), b]);
    map.set(b, [...(map.get(b) ?? []), a]);
  }
  return map;
}

function reachableFrom(start: string): Set<string> {
  const next = adjacency();
  const seen = new Set([start]);
  const queue = [start];
  while (queue.length > 0) {
    for (const n of next.get(queue.shift()!) ?? []) {
      if (!seen.has(n)) {
        seen.add(n);
        queue.push(n);
      }
    }
  }
  return seen;
}

describe('геометрия демо-площадки', () => {
  it('локальные метры ↔ градусы: обратное преобразование точнее 5 см', () => {
    for (const [u, v] of [
      [0, 0],
      [640, 15],
      [1460, -215],
      [-60, 380],
    ] as const) {
      const [bu, bv] = toLocalMeters(toLonLat(u, v));
      expect(Math.hypot(bu - u, bv - v)).toBeLessThan(0.05);
    }
  });

  it('есть что проверять: здания, дороги и полосы весов', () => {
    expect(solids.length).toBeGreaterThan(20);
    expect(solids.map((s) => s.id)).toContain('scale_house');
    const roadIds = ofKind('road').map((f) => f.id);
    expect(roadIds).toEqual(expect.arrayContaining(['road_scale_yard', 'road_wb1', 'road_wb2', 'road_main']));
  });

  it('ни одно здание, силос или склад не стоит на дороге или полосе (с учётом ширины)', () => {
    const conflicts: string[] = [];
    for (const road of ofKind(...ROAD_KINDS)) {
      const half = (road.properties.widthM ?? 0) / 2;
      const path = pathOf(road);
      for (const solid of solids) {
        const gap = polylinePolygonDistance(path, solid.ring);
        if (gap <= half) conflicts.push(`${solid.id} ⟂ ${road.id}: ${gap.toFixed(1)} м`);
      }
    }
    expect(conflicts).toEqual([]);
  });

  it('ни одно здание не стоит на пути машин: рёбра графа (асфальт 5,5 м) их не задевают', () => {
    const conflicts: string[] = [];
    for (const edge of graphEdges) {
      for (const solid of solids) {
        const gap = segmentPolygonDistance(edge.segment, solid.ring);
        if (gap <= DRIVEWAY_HALF_WIDTH_M) conflicts.push(`${solid.id} ⟂ ${edge.id}: ${gap.toFixed(1)} м`);
      }
    }
    expect(conflicts).toEqual([]);
  });

  it('операторская весов — на островке между полосами весов, по одну сторону от каждой', () => {
    const house = solids.find((s) => s.id === 'scale_house')!;
    const houseV = house.ring.map(([, v]) => v);
    const laneV = (id: string) => pathOf(site.features.find((f) => f.id === id)!)[0]![1];
    const [low, high] = [laneV('road_wb2'), laneV('road_wb1')].sort((a, b) => a - b);
    expect(Math.min(...houseV)).toBeGreaterThan(low!);
    expect(Math.max(...houseV)).toBeLessThan(high!);
  });

  it('островок между полосами весов свободен: пути машин его не пересекают', () => {
    const lane = (id: string) => pathOf(site.features.find((f) => f.id === id)!);
    const [north, south] = [lane('road_wb1'), lane('road_wb2')];
    const half = 4.5 / 2;
    // Прямые участки полос: от площадки за КПП до начала слияния.
    const [u0, u1] = [north[0]![0] + 4, north[1]![0] - 2];
    const [v0, v1] = [south[0]![1] + half, north[0]![1] - half];
    const island: Pt[] = [
      [u0, v0],
      [u1, v0],
      [u1, v1],
      [u0, v1],
      [u0, v0],
    ];
    const crossing = graphEdges.filter((e) => segmentPolygonDistance(e.segment, island) < 0.5).map((e) => e.id);
    expect(crossing).toEqual([]);
  });

  it('каждая весовая: граф проходит по платформе с запада на восток и достижим от съезда с трассы', () => {
    const fromJunction = reachableFrom(site.slots.junctionNode);
    const next = adjacency();
    const weighbridges = ofKind('weighbridge');
    expect(weighbridges.map((f) => f.properties.pointId).sort()).toEqual(Object.keys(site.slots.scales).sort());
    for (const wb of weighbridges) {
      const ring = ringOf(wb);
      const onPlatform = site.graph.nodes.filter((n) => insideRing(local(n.at), ring)).map((n) => n.id);
      expect(onPlatform, wb.id).toHaveLength(1);
      const platformNode = onPlatform[0]!;
      const slots = site.slots.scales[wb.properties.pointId!]!;
      // Въезд и съезд — соседи вершины на платформе: машина проезжает платформу насквозь.
      expect(next.get(platformNode)).toEqual(expect.arrayContaining([slots.westNode, slots.eastNode]));
      expect(fromJunction.has(platformNode), wb.id).toBe(true);
      // Место машины на весах — на самой платформе.
      expect(insideRing(local(slots.platform.at), ring), wb.id).toBe(true);
      // С весов — к выезду и ко всем местам разгрузки/погрузки.
      const fromPlatform = reachableFrom(platformNode);
      expect(fromPlatform.has(site.slots.exitPath[0]!)).toBe(true);
      for (const bay of Object.values(site.slots.bays)) expect(fromPlatform.has(bay.node)).toBe(true);
    }
  });

  it('полоса каждой весовой проходит по её платформе', () => {
    for (const wb of ofKind('weighbridge')) {
      const lane = site.features.find((f) => f.id === `road_${wb.properties.pointId}`)!;
      const ring = ringOf(wb);
      expect(polylinePolygonDistance(pathOf(lane), ring), wb.id).toBe(0);
    }
  });
});
