/**
 * Живые данные генплана: подписи над весами, стоянкой, КПП и площадкой проверки,
 * состояние объектов (занятые места, весы под машиной, шлагбаум) — для feature-state.
 * Чистые функции: на вход — места машин и показания оборудования, на выход — данные для карты.
 */
import type { BarrierState, GateStateDTO, ScaleStateDTO, SiteDTO, SiteFeature, VisitDTO } from '@tz/shared';
import type { Feature, FeatureCollection, Point } from 'geojson';
import { bearingDeg, offsetLonLat, type LonLat } from '../geo/geodesy';
import { ON_PLATFORM_KG, type Station } from '../site/stations';
import { STATE_COLORS, type SitePalette } from './palette';

export interface LiveTexts {
  readonly siteName: string;
  /** «Весовая №1 · 24 860 кг» / «Весовая №1 · свободна» / «Весовая №1 · нет связи». */
  weighbridge(name: string, scale: ScaleStateDTO | undefined): string;
  /** «Стоянка: 12 из 60». */
  parking(occupied: number, total: number): string;
  /** «КПП · шлагбаум закрыт» / «КПП · нет связи со шлагбаумом». */
  gate(look: GateLook | null): string;
  /** «На проверке: 2». */
  hold(count: number): string;
}

export interface LiveLabelProps {
  readonly role: 'name' | 'weighbridge' | 'parking' | 'gate' | 'hold';
  readonly text: string;
  readonly color: string;
  readonly anchor: 'top' | 'bottom' | 'center' | 'left' | 'right';
  /** Объект, к которому относится подпись (щелчок по подписи = щелчок по объекту). */
  readonly fid: string;
}

/** Опорные объекты генплана, вычисляются один раз. */
export interface SiteIndex {
  readonly weighbridges: ReadonlyMap<string, { fid: string; center: LonLat; name: string }>;
  readonly bays: ReadonlyMap<string, string>;
  readonly parking: { fid: string; center: LonLat } | null;
  readonly gatehouse: { fid: string; center: LonLat } | null;
  readonly hold: { fid: string; center: LonLat } | null;
  readonly barriers: ReadonlyMap<string, string>;
  readonly stallCount: number;
}

export function polygonCenter(feature: SiteFeature): LonLat | null {
  const geometry = feature.geometry;
  if (geometry.type === 'Point') return geometry.coordinates;
  const ring = geometry.type === 'Polygon' ? geometry.coordinates[0] : geometry.coordinates;
  if (!ring || ring.length === 0) return null;
  const closed = ring.length > 1 && ring[0]![0] === ring[ring.length - 1]![0] && ring[0]![1] === ring[ring.length - 1]![1];
  const points = closed ? ring.slice(0, -1) : ring;
  const lon = points.reduce((s, p) => s + p[0], 0) / points.length;
  const lat = points.reduce((s, p) => s + p[1], 0) / points.length;
  return [lon, lat];
}

export function indexSite(site: Pick<SiteDTO, 'features' | 'slots'>, nameOf: (feature: SiteFeature) => string): SiteIndex {
  const weighbridges = new Map<string, { fid: string; center: LonLat; name: string }>();
  const bays = new Map<string, string>();
  const barriers = new Map<string, string>();
  let parking: SiteIndex['parking'] = null;
  let gatehouse: SiteIndex['gatehouse'] = null;
  let hold: SiteIndex['hold'] = null;
  for (const f of site.features) {
    const p = f.properties;
    const center = polygonCenter(f);
    if (!center) continue;
    if (p.kind === 'weighbridge' && p.pointId) weighbridges.set(p.pointId, { fid: f.id, center, name: nameOf(f) });
    else if (p.kind === 'bay' && p.pointId) bays.set(p.pointId, f.id);
    else if (p.kind === 'barrier' && p.lane) barriers.set(p.lane, f.id);
    else if (p.kind === 'parking') parking = { fid: f.id, center };
    else if (p.kind === 'gatehouse') gatehouse = { fid: f.id, center };
    else if (p.kind === 'hold_area') hold = { fid: f.id, center };
  }
  return { weighbridges, bays, parking, gatehouse, hold, barriers, stallCount: site.slots.parking.length };
}

/**
 * Что показываем на КПП: положение стрелы или неисправность, которая требует действия:
 *   offline  — нет связи с контроллером шлагбаума (стрела не откроется по камере);
 *   obstacle — стрела опущена, ИК-луч под ней перекрыт, а на петле машины нет: под стрелой помеха
 *              (человек, предмет). При открытой стреле так бывает и в норме — хвост машины ещё в луче,
 *              а с петли она уже съехала, поэтому помехой считаем только при опущенной.
 */
export type GateLook = BarrierState | 'offline' | 'obstacle';

export function gateLook(gate: GateStateDTO | undefined): GateLook | null {
  if (!gate) return null;
  if (!gate.sensors.controllerOnline) return 'offline';
  if (gate.barrier === 'closed' && gate.sensors.irBeamBlocked && !gate.sensors.loopOccupied) return 'obstacle';
  return gate.barrier;
}

/** Состояние линии шлагбаума на генплане (feature-state 'barrier'). */
export type BarrierLineState = BarrierState | 'fault' | 'none';

/** Какой полосе КПП принадлежит текущее открытие шлагбаума (по каналу рейса на КПП). */
function activeEntryLanes(gate: GateStateDTO | undefined, visitById: (id: string) => VisitDTO | undefined): readonly ('booked' | 'walk_in')[] {
  const visit = gate?.currentVisitId ? visitById(gate.currentVisitId) : undefined;
  if (!visit) return ['booked', 'walk_in'];
  return [visit.channel === 'walk_in' ? 'walk_in' : 'booked'];
}

export interface LiveInput {
  readonly index: SiteIndex;
  readonly stations: ReadonlyMap<string, Station>;
  readonly scales: Readonly<Record<string, ScaleStateDTO | undefined>>;
  readonly gate: GateStateDTO | undefined;
  readonly visitById: (id: string) => VisitDTO | undefined;
}

/** Состояния объектов: fid → { occupied | busy | count | barrier }. */
export function liveFeatureStates(input: LiveInput, stallFid: (stallIndex: number) => string | null): Map<string, Record<string, unknown>> {
  const states = new Map<string, Record<string, unknown>>();
  const { index, stations, scales } = input;

  for (let i = 0; i < index.stallCount; i++) {
    const fid = stallFid(i);
    if (fid) states.set(fid, { occupied: false });
  }
  let holdCount = 0;
  const busyBays = new Set<string>();
  for (const station of stations.values()) {
    if (station.kind === 'parking' && station.stall !== undefined) {
      const fid = stallFid(station.stall - 1);
      if (fid) states.set(fid, { occupied: true });
    } else if (station.kind === 'bay' && station.bayId) {
      busyBays.add(station.bayId);
    } else if (station.kind === 'hold') {
      holdCount += 1;
    }
  }
  for (const [pointId, fid] of index.bays) states.set(fid, { busy: busyBays.has(pointId) });
  for (const [scaleId, wb] of index.weighbridges) {
    const scale = scales[scaleId];
    states.set(wb.fid, { busy: !!scale && scale.visitId !== null && scale.kg >= ON_PLATFORM_KG });
  }
  if (index.hold) states.set(index.hold.fid, { count: holdCount });

  const lanes = activeEntryLanes(input.gate, input.visitById);
  const look = gateLook(input.gate);
  const fault = look === 'offline' || look === 'obstacle';
  for (const [lane, fid] of index.barriers) {
    // Шлагбаум выезда сервер не передаёт — рисуем его нейтральным; въезд без машины на КПП — закрыт.
    // Неисправность (контроллер один на КПП) — на обеих полосах въезда.
    const isEntry = lane === 'booked' || lane === 'walk_in';
    const barrier: BarrierLineState = !isEntry || !input.gate ? 'none' : fault ? 'fault' : lanes.includes(lane) ? input.gate.barrier : 'closed';
    states.set(fid, { barrier });
  }
  return states;
}

/**
 * Цвет подписи КПП (docs/DATA_PRINCIPLES.md §4): закрытый шлагбаум — обычное состояние, нейтральный;
 * стрела движется — процесс (синий); открыт — зелёный; красный — только неисправность (нужно действие).
 */
function gateColor(look: GateLook, palette: SitePalette): string {
  switch (look) {
    case 'closed':
      return palette.textMuted;
    case 'opening':
    case 'closing':
      return STATE_COLORS.process;
    case 'open':
      return STATE_COLORS.ok;
    case 'offline':
    case 'obstacle':
      return STATE_COLORS.action;
  }
}

/** Подписи с живыми значениями. */
export function liveLabels(
  input: LiveInput & { readonly siteCenter: LonLat; readonly texts: LiveTexts; readonly palette: SitePalette },
): FeatureCollection<Point, LiveLabelProps> {
  const { index, stations, scales, texts, palette } = input;
  const features: Feature<Point, LiveLabelProps>[] = [];
  const add = (at: LonLat, props: LiveLabelProps) =>
    features.push({ type: 'Feature', geometry: { type: 'Point', coordinates: [at[0], at[1]] }, properties: props });

  add(input.siteCenter, { role: 'name', text: texts.siteName, color: palette.text, anchor: 'top', fid: '' });

  // Подписи весов — снаружи пары платформ, чтобы не лечь на машину.
  const centers = [...index.weighbridges.values()].map((w) => w.center);
  const mid: LonLat | null = centers.length
    ? [centers.reduce((s, c) => s + c[0], 0) / centers.length, centers.reduce((s, c) => s + c[1], 0) / centers.length]
    : null;
  for (const [scaleId, wb] of index.weighbridges) {
    const scale = scales[scaleId];
    const outward = mid && centers.length > 1 ? bearingDeg(mid, wb.center) : 0;
    const north = Math.cos((outward * Math.PI) / 180) >= 0;
    const busy = !!scale && scale.visitId !== null && scale.kg >= ON_PLATFORM_KG;
    add(offsetLonLat(wb.center, outward, 4), {
      role: 'weighbridge',
      text: texts.weighbridge(wb.name, scale),
      color: !scale || !scale.online ? STATE_COLORS.action : busy ? STATE_COLORS.process : palette.textMuted,
      anchor: north ? 'bottom' : 'top',
      fid: wb.fid,
    });
  }

  if (index.parking) {
    let occupied = 0;
    for (const station of stations.values()) if (station.kind === 'parking') occupied += 1;
    add(index.parking.center, { role: 'parking', text: texts.parking(occupied, index.stallCount), color: palette.text, anchor: 'center', fid: index.parking.fid });
  }

  if (index.gatehouse) {
    const look = gateLook(input.gate);
    add(index.gatehouse.center, {
      role: 'gate',
      text: texts.gate(look),
      color: look ? gateColor(look, palette) : palette.textMuted,
      anchor: 'top',
      fid: index.gatehouse.fid,
    });
  }

  if (index.hold) {
    let held = 0;
    for (const station of stations.values()) if (station.kind === 'hold') held += 1;
    if (held > 0) add(index.hold.center, { role: 'hold', text: texts.hold(held), color: STATE_COLORS.action, anchor: 'center', fid: index.hold.fid });
  }

  return { type: 'FeatureCollection', features };
}
