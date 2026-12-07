/**
 * «Цифровой двойник» площадки: из плоского генплана (SiteDTO) строим то, что видно с дрона, —
 * объёмы для 3D (здания, силосы, купол склада клинкера, труба с маркировкой, конусы складов навалом,
 * конвейерные галереи на опорах), тени от них и стоп-линии перед шлагбаумами.
 *
 * Чистые функции без MapLibre и DOM: на вход — генплан, на выход — GeoJSON. Работают для любого
 * завода, а не только демо: материал кровли выбирается по виду объекта, высоте и форме.
 */
import type { SiteDTO, SiteFeature } from '@tz/shared';
import type { Feature, FeatureCollection, LineString, Polygon } from 'geojson';
import { bearingDeg, offsetLonLat, type LonLat } from '../geo/geodesy';
import { MATERIAL_GROUND, ROOF_COLORS, type RoofMaterial } from './palette';

/** Часть объёма: основание и верх, м; цвет; fid — объект генплана (щелчок по части = по объекту). */
export interface VolumeProps {
  readonly fid: string;
  readonly kind: string;
  readonly color: string;
  readonly base: number;
  readonly height: number;
}

export interface TwinProps {
  readonly role: 'shadow' | 'stopline' | 'driveway';
  readonly fid: string;
}

/** Солнце на юго-юго-западе (как свет 3D в стиле): тени ложатся на северо-северо-восток. */
export const SUN_AZIMUTH_DEG = 210;
/** Длина тени на метр высоты (солнце ≈ 60° над горизонтом). */
const SHADOW_PER_M = 0.55;
/** Стоп-линия — за 2,5 м до шлагбаума по ходу движения. */
const STOP_LINE_OFFSET_M = 2.5;

// ───────────────────────────── Локальная плоская система, м ─────────────────────────────

interface Frame {
  toXY(p: LonLat): [number, number];
  toLonLat(x: number, y: number): LonLat;
}

function localFrame(origin: LonLat): Frame {
  const kx = Math.cos((origin[1] * Math.PI) / 180) * 111_320;
  const ky = 110_574;
  return {
    toXY: (p) => [(p[0] - origin[0]) * kx, (p[1] - origin[1]) * ky],
    toLonLat: (x, y) => [origin[0] + x / kx, origin[1] + y / ky],
  };
}

/** Внешнее кольцо без замыкающей точки. */
function openRing(feature: SiteFeature): LonLat[] {
  if (feature.geometry.type !== 'Polygon') return [];
  const ring = feature.geometry.coordinates[0] ?? [];
  const last = ring[ring.length - 1];
  const first = ring[0];
  return first && last && first[0] === last[0] && first[1] === last[1] ? ring.slice(0, -1) : [...ring];
}

function close(ring: readonly LonLat[]): LonLat[] {
  return ring.length > 0 ? [...ring, ring[0]!] : [];
}

function centroidXY(points: readonly [number, number][]): [number, number] {
  const n = Math.max(1, points.length);
  return [points.reduce((s, p) => s + p[0], 0) / n, points.reduce((s, p) => s + p[1], 0) / n];
}

/** Длина и ширина прямоугольника (или габарит многоугольника) по его рёбрам, м. */
export function footprintSize(ring: readonly LonLat[]): { long: number; short: number; area: number } {
  if (ring.length < 3) return { long: 0, short: 0, area: 0 };
  const frame = localFrame(ring[0]!);
  const pts = ring.map((p) => frame.toXY(p));
  let area = 0;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i]!;
    const b = pts[(i + 1) % pts.length]!;
    area += a[0] * b[1] - b[0] * a[1];
  }
  area = Math.abs(area) / 2;
  // Габарит вдоль самого длинного ребра — для повёрнутых прямоугольников это их стороны.
  let best = 0;
  let angle = 0;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i]!;
    const b = pts[(i + 1) % pts.length]!;
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (len > best) {
      best = len;
      angle = Math.atan2(b[1] - a[1], b[0] - a[0]);
    }
  }
  const ux = Math.cos(angle);
  const uy = Math.sin(angle);
  const along = pts.map((p) => p[0] * ux + p[1] * uy);
  const across = pts.map((p) => -p[0] * uy + p[1] * ux);
  const l = Math.max(...along) - Math.min(...along);
  const w = Math.max(...across) - Math.min(...across);
  return { long: Math.max(l, w), short: Math.min(l, w), area };
}

/** Кольцо, сжатое к центру на долю k (0 — без изменений). Для выпуклых фигур (прямоугольник, круг) — ровный уступ. */
function shrinkRing(ring: readonly LonLat[], k: number): LonLat[] {
  if (ring.length === 0) return [];
  const frame = localFrame(ring[0]!);
  const pts = ring.map((p) => frame.toXY(p));
  const [cx, cy] = centroidXY(pts);
  return pts.map(([x, y]) => frame.toLonLat(cx + (x - cx) * (1 - k), cy + (y - cy) * (1 - k)));
}

function circleRing(center: LonLat, radiusM: number, segments = 32): LonLat[] {
  const out: LonLat[] = [];
  for (let i = 0; i < segments; i++) out.push(offsetLonLat(center, (360 * i) / segments, radiusM));
  return out;
}

/** Выпуклая оболочка (монотонная цепь Эндрю) — для тени объекта. */
export function convexHull(points: readonly [number, number][]): [number, number][] {
  const pts = [...points].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  if (pts.length < 3) return pts;
  const cross = (o: [number, number], a: [number, number], b: [number, number]) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lower: [number, number][] = [];
  for (const p of pts) {
    while (lower.length >= 2 && cross(lower[lower.length - 2]!, lower[lower.length - 1]!, p) <= 0) lower.pop();
    lower.push(p);
  }
  const upper: [number, number][] = [];
  for (let i = pts.length - 1; i >= 0; i--) {
    const p = pts[i]!;
    while (upper.length >= 2 && cross(upper[upper.length - 2]!, upper[upper.length - 1]!, p) <= 0) upper.pop();
    upper.push(p);
  }
  return [...lower.slice(0, -1), ...upper.slice(0, -1)];
}

// ───────────────────────────── Материалы ─────────────────────────────

/** Простой устойчивый хеш строки — разнообразие кровель без случайности. */
function hash(text: string): number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  return h >>> 0;
}

const ROOF_VARIETY: readonly RoofMaterial[] = ['metal_light', 'metal_blue', 'metal_light', 'concrete'];
/** Склады продукции — синий профлист (как у большинства цементных заводов в регионе). */
const PRODUCT_MATERIALS = new Set(['cement_bag', 'cement_bulk']);

/**
 * Материал кровли по виду, высоте и форме: башни выше 60 м — бетон, длинные узкие (печь, трубопровод) — ржавая сталь,
 * небольшие приёмные бункеры сырья — сталь с ржавчиной, склады продукции — синий профлист, остальное — по хешу id.
 */
export function roofMaterial(feature: SiteFeature): RoofMaterial {
  const p = feature.properties;
  const height = p.heightM ?? 0;
  if (p.kind === 'gatehouse') return 'white';
  if (p.kind === 'stack') return 'stack';
  if (p.kind === 'silo') return 'white';
  const { long, short, area } = footprintSize(openRing(feature));
  if (height >= 60) return 'concrete';
  if (short > 0 && long / short >= 6) return 'rust';
  if (p.materialId && PRODUCT_MATERIALS.has(p.materialId)) return 'metal_blue';
  if (p.materialId && area < 1200) return 'rust';
  if (height <= 6) return 'white';
  return ROOF_VARIETY[hash(feature.id) % ROOF_VARIETY.length]!;
}

/** Цвет материала навалом: настоящий (известняк, уголь…) или запасной из справочника. */
export function bulkColor(materialId: string | null, fallback: (id: string) => string | undefined): string {
  if (!materialId) return '#B9B2A3';
  return MATERIAL_GROUND[materialId] ?? fallback(materialId) ?? '#B9B2A3';
}

// ───────────────────────────── Объёмы ─────────────────────────────

/** Купол считаем по радиусу: силос шире 40 м — это склад-купол (клинкер), а не банка. */
const DOME_MIN_RADIUS_M = 20;

function volume(fid: string, kind: string, ring: readonly LonLat[], color: string, base: number, height: number): Feature<Polygon, VolumeProps> {
  return { type: 'Feature', geometry: { type: 'Polygon', coordinates: [close(ring)] }, properties: { fid, kind, color, base, height } };
}

function radiusOf(ring: readonly LonLat[]): { center: LonLat; radius: number } {
  const frame = localFrame(ring[0]!);
  const pts = ring.map((p) => frame.toXY(p));
  const [cx, cy] = centroidXY(pts);
  const radius = pts.reduce((s, [x, y]) => s + Math.hypot(x - cx, y - cy), 0) / pts.length;
  return { center: frame.toLonLat(cx, cy), radius };
}

/** Купол: стена до трети высоты, дальше — концентрические уступы по профилю полусферы. */
function domeParts(f: SiteFeature, ring: readonly LonLat[], height: number): Feature<Polygon, VolumeProps>[] {
  const { center, radius } = radiusOf(ring);
  const wall = height * 0.3;
  const steps = 7;
  const parts = [volume(f.id, f.properties.kind, circleRing(center, radius, 48), ROOF_COLORS.dome, 0, wall)];
  for (let i = 0; i < steps; i++) {
    const a0 = (i / steps) * (Math.PI / 2);
    const a1 = ((i + 1) / steps) * (Math.PI / 2);
    const top = wall + (height - wall) * Math.sin(a1);
    parts.push(volume(f.id, f.properties.kind, circleRing(center, radius * Math.cos(a0), 48), ROOF_COLORS.dome, 0, top));
  }
  return parts;
}

/** Дымовая труба: бетон, наверху — красно-белая маркировка для авиации. */
function stackParts(f: SiteFeature, ring: readonly LonLat[], height: number): Feature<Polygon, VolumeProps>[] {
  const parts = [volume(f.id, 'stack', ring, ROOF_COLORS.stack, 0, height * 0.7)];
  const bands = 6;
  const band = (height * 0.3) / bands;
  for (let i = 0; i < bands; i++) {
    const color = i % 2 === 0 ? ROOF_COLORS.stack_red : ROOF_COLORS.stack_white;
    parts.push(volume(f.id, 'stack', shrinkRing(ring, 0.04 * i), color, height * 0.7 + i * band, height * 0.7 + (i + 1) * band));
  }
  return parts;
}

/** Склад навалом: три уступа «конуса» в цвет материала. */
function stockpileParts(f: SiteFeature, ring: readonly LonLat[], color: string): Feature<Polygon, VolumeProps>[] {
  const { short } = footprintSize(ring);
  const top = Math.min(12, Math.max(4, short * 0.22));
  return [
    volume(f.id, 'stockpile', shrinkRing(ring, 0.04), color, 0, top * 0.4),
    volume(f.id, 'stockpile', shrinkRing(ring, 0.24), color, 0, top * 0.75),
    volume(f.id, 'stockpile', shrinkRing(ring, 0.46), color, 0, top),
  ];
}

/** Конвейерная галерея: короб шириной 3 м на высоте 10–13 м и опоры через ~18 м. */
const GALLERY = { width: 3, base: 10, height: 13, pillarStep: 18, pillar: 0.9 } as const;

function galleryParts(f: SiteFeature, line: readonly LonLat[]): Feature<Polygon, VolumeProps>[] {
  const parts: Feature<Polygon, VolumeProps>[] = [];
  for (let i = 1; i < line.length; i++) {
    const a = line[i - 1]!;
    const b = line[i]!;
    const course = bearingDeg(a, b);
    const left = course - 90;
    const right = course + 90;
    const half = GALLERY.width / 2;
    const box = [offsetLonLat(a, left, half), offsetLonLat(b, left, half), offsetLonLat(b, right, half), offsetLonLat(a, right, half)];
    parts.push(volume(f.id, 'conveyor', box, ROOF_COLORS.gallery, GALLERY.base, GALLERY.height));
    const frame = localFrame(a);
    const [bx, by] = frame.toXY(b);
    const length = Math.hypot(bx, by);
    const count = Math.max(1, Math.floor(length / GALLERY.pillarStep));
    for (let k = 0; k <= count; k++) {
      if (k === 0 && i > 1) continue; // опора на изломе уже стоит
      const t = count === 0 ? 0 : k / count;
      const at = frame.toLonLat(bx * t, by * t);
      const s = GALLERY.pillar / 2;
      const pillar = [offsetLonLat(offsetLonLat(at, course, s), left, s), offsetLonLat(offsetLonLat(at, course, s), right, s), offsetLonLat(offsetLonLat(at, course, -s), right, s), offsetLonLat(offsetLonLat(at, course, -s), left, s)];
      parts.push(volume(f.id, 'pillar', pillar, ROOF_COLORS.pillar, 0, GALLERY.base));
    }
  }
  return parts;
}

/** Все объёмы площадки (для fill-extrusion и для «крыш» в 2D). */
export function buildVolumes(site: Pick<SiteDTO, 'features'>, materialColor: (id: string) => string | undefined): FeatureCollection<Polygon, VolumeProps> {
  const features: Feature<Polygon, VolumeProps>[] = [];
  for (const f of site.features) {
    const p = f.properties;
    if (p.kind === 'conveyor' && f.geometry.type === 'LineString') {
      features.push(...galleryParts(f, f.geometry.coordinates));
      continue;
    }
    const ring = openRing(f);
    if (ring.length < 3) continue;
    const height = p.heightM ?? 0;
    switch (p.kind) {
      case 'building':
      case 'gatehouse':
        features.push(volume(f.id, p.kind, ring, ROOF_COLORS[roofMaterial(f)], 0, Math.max(3, height)));
        break;
      case 'silo':
        if (radiusOf(ring).radius >= DOME_MIN_RADIUS_M) features.push(...domeParts(f, ring, Math.max(10, height)));
        else features.push(volume(f.id, 'silo', ring, ROOF_COLORS.white, 0, Math.max(5, height)));
        break;
      case 'stack':
        features.push(...stackParts(f, ring, Math.max(20, height)));
        break;
      case 'stockpile':
        features.push(...stockpileParts(f, ring, bulkColor(p.materialId, materialColor)));
        break;
      default:
        break;
    }
  }
  return { type: 'FeatureCollection', features };
}

// ───────────────────────────── Тени и стоп-линии ─────────────────────────────

/**
 * Тень объекта на земле: выпуклая оболочка его частей и их копий, сдвинутых от солнца на высоту × SHADOW_PER_M.
 * Одна тень на объект (купол, труба с поясами, уступы склада), иначе полупрозрачные тени частей легли бы
 * друг на друга пятнами. Галерея конвейера — по участку: у Г-образной оболочка закрыла бы полцеха.
 */
export function buildShadows(volumes: FeatureCollection<Polygon, VolumeProps>): Feature<Polygon, TwinProps>[] {
  const away = SUN_AZIMUTH_DEG + 180;
  const groups = new Map<string, { fid: string; points: LonLat[]; heights: number[] }>();
  volumes.features.forEach((v, index) => {
    if (v.properties.kind === 'pillar') return;
    const key = v.properties.kind === 'conveyor' ? `${v.properties.fid}#${index}` : v.properties.fid;
    const group = groups.get(key) ?? { fid: v.properties.fid, points: [], heights: [] };
    for (const p of v.geometry.coordinates[0]!.slice(0, -1)) {
      group.points.push(p as LonLat, p as LonLat);
      group.heights.push(v.properties.base, v.properties.height);
    }
    groups.set(key, group);
  });
  const out: Feature<Polygon, TwinProps>[] = [];
  for (const group of groups.values()) {
    if (group.points.length < 3) continue;
    const frame = localFrame(group.points[0]!);
    const shifted = group.points.map((p, i) => frame.toXY(offsetLonLat(p, away, group.heights[i]! * SHADOW_PER_M)));
    const hull = convexHull(shifted);
    if (hull.length < 3) continue;
    out.push({
      type: 'Feature',
      geometry: { type: 'Polygon', coordinates: [close(hull.map(([x, y]) => frame.toLonLat(x, y)))] },
      properties: { role: 'shadow', fid: group.fid },
    });
  }
  return out;
}

/** Стоп-линии перед шлагбаумами: въезд — по ходу полосы, выезд — навстречу (машины едут к трассе). */
export function buildStopLines(site: Pick<SiteDTO, 'features'>): Feature<LineString, TwinProps>[] {
  const lanes = new Map<string, LonLat[]>();
  for (const f of site.features) {
    if (f.properties.kind === 'lane' && f.properties.lane && f.geometry.type === 'LineString') lanes.set(f.properties.lane, f.geometry.coordinates);
  }
  const out: Feature<LineString, TwinProps>[] = [];
  for (const f of site.features) {
    if (f.properties.kind !== 'barrier' || !f.properties.lane || f.geometry.type !== 'LineString') continue;
    const lane = lanes.get(f.properties.lane);
    if (!lane || lane.length < 2) continue;
    const course = bearingDeg(lane[lane.length - 2]!, lane[lane.length - 1]!);
    const travel = f.properties.lane === 'exit' ? course + 180 : course;
    const coords = f.geometry.coordinates.map((p) => offsetLonLat(p, travel + 180, STOP_LINE_OFFSET_M));
    out.push({ type: 'Feature', geometry: { type: 'LineString', coordinates: coords }, properties: { role: 'stopline', fid: f.id } });
  }
  return out;
}

/** Точка внутри многоугольника (луч вдоль долготы). */
function insideRing(p: LonLat, ring: readonly LonLat[]): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const a = ring[i]!;
    const b = ring[j]!;
    if (a[1] > p[1] !== b[1] > p[1] && p[0] < ((b[0] - a[0]) * (p[1] - a[1])) / (b[1] - a[1]) + a[0]) inside = !inside;
  }
  return inside;
}

/**
 * Проезды: рёбра графа движения, где машины на самом деле ездят (от шлагбаума к весам, съезды к местам
 * разгрузки, к площадке проверки). На генплане это часто не дороги, а укатанные площадки — рисуем их
 * асфальтом без разметки под дорогами. Проходы стоянки не рисуем — стоянка гравийная.
 */
export function buildDriveways(site: Pick<SiteDTO, 'features' | 'graph'>): Feature<LineString, TwinProps>[] {
  const nodes = new Map(site.graph.nodes.map((n) => [n.id, n.at]));
  const parking = site.features.filter((f) => f.properties.kind === 'parking').map(openRing);
  const inParking = (p: LonLat) => parking.some((ring) => insideRing(p, ring));
  const out: Feature<LineString, TwinProps>[] = [];
  for (const [from, to] of site.graph.edges) {
    const a = nodes.get(from);
    const b = nodes.get(to);
    if (!a || !b || (inParking(a) && inParking(b))) continue;
    out.push({ type: 'Feature', geometry: { type: 'LineString', coordinates: [a, b] }, properties: { role: 'driveway', fid: `${from}-${to}` } });
  }
  return out;
}

/** Плоские производные слои площадки: проезды, тени и стоп-линии. */
export function buildTwinGround(
  site: Pick<SiteDTO, 'features' | 'graph'>,
  volumes: FeatureCollection<Polygon, VolumeProps>,
): FeatureCollection<Polygon | LineString, TwinProps> {
  return { type: 'FeatureCollection', features: [...buildDriveways(site), ...buildShadows(volumes), ...buildStopLines(site)] };
}
