/**
 * Анимация машин: из «где машина должна быть» (цели) делает плавное движение по дорогам.
 *
 *  - в пути: между отметками GPS машина едет по линии маршрута (без срезов углов) за то же время,
 *    что прошло между отметками, — движение непрерывное, с отставанием на одну отметку;
 *  - приехала: доезжает по маршруту до съезда и дальше по проездам завода до своего места;
 *  - сменила место на территории: едет кратчайшим проездом (site.graph), не сквозь здания;
 *  - рейс завершён: выезжает по пути выезда и исчезает.
 * Новая на экране машина сразу ставится на место (без «въезда» всех машин при открытии карты).
 *
 * Время — реальное (performance.now()), скорость движения учитывает ускорение демо-часов.
 */
import type { SiteDTO } from '@tz/shared';
import { distanceM, type LonLat } from '../geo/geodesy';
import { pointAt, slicePolyline } from '../geo/polyline';
import { planNodeRoute, planSitePath, type PathStart, type PlannedPath } from '../site/paths';
import type { SiteRouter } from '../site/router';
import type { Station } from '../site/stations';
import { createMotion, nextNodeAhead, sampleMotion, type Motion } from './motion';
import type { RouteTrack } from './routeTracks';

export type TruckTarget =
  /** В пути по маршруту: пройдено distance м от начала. estimated — без GPS, по остатку пути. */
  | { readonly kind: 'route'; readonly visitId: string; readonly routeId: string; readonly distance: number; readonly estimated: boolean }
  /** В пути вне маршрута (маршрут неизвестен или машина съехала с него) — по GPS. */
  | { readonly kind: 'free'; readonly visitId: string; readonly at: LonLat }
  | { readonly kind: 'site'; readonly visitId: string; readonly station: Station }
  | { readonly kind: 'exit'; readonly visitId: string };

export interface TruckFrame {
  readonly id: string;
  readonly at: LonLat;
  readonly heading: number;
  readonly moving: boolean;
  readonly estimated: boolean;
  /** На территории завода (а не на трассе). */
  readonly onSite: boolean;
}

/** Скорости для анимации (в «демо-времени»): трасса ~60 км/ч, территория ~18 км/ч. */
const ROUTE_SPEED_MPS = 16.7;
const SITE_SPEED_MPS = 5;
/** Границы длительности анимации в реальном времени, мс. */
const GPS_MIN_MS = 800;
const GPS_MAX_MS = 8_000;
const SITE_MIN_MS = 1_200;
const SITE_MAX_MS = 12_000;
const ARRIVAL_MAX_MS = 15_000;
/** Дрожание GPS назад по маршруту меньше этого игнорируем. */
const GPS_JITTER_M = 30;

interface TruckState {
  mode: 'route' | 'free' | 'site' | 'leaving';
  at: LonLat;
  heading: number;
  motion: Motion | null;
  estimated: boolean;
  routeId: string | null;
  /** Целевое расстояние по маршруту (куда едет или где стоит). */
  routeDistance: number;
  /** Откуда по маршруту начато текущее движение. */
  routeFrom: number;
  /** Реальное время последней смены цели в пути — по нему длительность следующего отрезка. */
  lastFixMs: number;
  stationKey: string | null;
  restNode: string | null;
  /** Вершина, где машина окажется в конце текущего движения. */
  motionRestNode: string | null;
}

export interface AnimatorDeps {
  readonly site: Pick<SiteDTO, 'slots' | 'graph' | 'junction'>;
  readonly router: SiteRouter;
  readonly routes: ReadonlyMap<string, RouteTrack>;
}

export class TruckAnimator {
  private readonly trucks = new Map<string, TruckState>();
  private readonly restCache = new Map<string, string>();

  constructor(private readonly deps: AnimatorDeps) {}

  /** clockSpeed — во сколько раз демо-время быстрее реального (0 и меньше — как 1). */
  update(targets: Iterable<TruckTarget>, nowMs: number, clockSpeed: number): void {
    const speed = clockSpeed > 0 ? clockSpeed : 1;
    const seen = new Set<string>();
    for (const target of targets) {
      seen.add(target.visitId);
      const state = this.trucks.get(target.visitId);
      if (!state) this.create(target, nowMs);
      else this.retarget(target.visitId, state, target, nowMs, speed);
    }
    for (const [id, state] of this.trucks) {
      // Выезжающая машина доезжает до трассы, даже если рейс уже пропал из данных.
      if (!seen.has(id) && !(state.mode === 'leaving' && state.motion)) this.trucks.delete(id);
    }
  }

  /** Положение всех машин в момент nowMs. Доехавшие до трассы при выезде удаляются. */
  frames(nowMs: number): TruckFrame[] {
    const out: TruckFrame[] = [];
    for (const [id, state] of this.trucks) {
      let moving = false;
      if (state.motion) {
        const s = sampleMotion(state.motion, nowMs);
        state.at = s.at;
        state.heading = s.heading;
        moving = !s.done;
        if (s.done) {
          state.motion = null;
          state.restNode = state.motionRestNode ?? state.restNode;
          if (state.mode === 'leaving') {
            this.trucks.delete(id);
            continue;
          }
        }
      }
      out.push({ id, at: state.at, heading: state.heading, moving, estimated: state.estimated, onSite: state.mode === 'site' || state.mode === 'leaving' });
    }
    return out;
  }

  isAnimating(nowMs: number): boolean {
    for (const state of this.trucks.values()) {
      if (state.motion && nowMs < state.motion.startMs + state.motion.durationMs + 50) return true;
    }
    return false;
  }

  has(id: string): boolean {
    return this.trucks.has(id);
  }

  /** Текущее место машины (для «следить» и «показать на карте»). */
  positionOf(id: string): LonLat | null {
    return this.trucks.get(id)?.at ?? null;
  }

  // ───────────────────────────── Появление ─────────────────────────────

  private create(target: TruckTarget, nowMs: number): void {
    const base = { motion: null, estimated: false, routeId: null, routeDistance: 0, routeFrom: 0, lastFixMs: nowMs, stationKey: null, restNode: null, motionRestNode: null };
    switch (target.kind) {
      case 'route': {
        const track = this.deps.routes.get(target.routeId);
        if (!track) return;
        const p = pointAt(track.line, target.distance);
        this.trucks.set(target.visitId, {
          ...base,
          mode: 'route',
          at: p.at,
          heading: p.heading,
          estimated: target.estimated,
          routeId: target.routeId,
          routeDistance: target.distance,
          routeFrom: target.distance,
        });
        return;
      }
      case 'free':
        this.trucks.set(target.visitId, { ...base, mode: 'free', at: target.at, heading: 0, estimated: false });
        return;
      case 'site':
        this.trucks.set(target.visitId, {
          ...base,
          mode: 'site',
          at: target.station.at,
          heading: target.station.headingDeg,
          stationKey: target.station.key,
          restNode: this.canonicalRest(target.station),
        });
        return;
      case 'exit':
        // Завершённый рейс, которого не было на карте, не показываем.
        return;
    }
  }

  // ───────────────────────────── Смена цели ─────────────────────────────

  private retarget(id: string, state: TruckState, target: TruckTarget, nowMs: number, speed: number): void {
    switch (target.kind) {
      case 'route':
        return this.toRoute(id, state, target, nowMs);
      case 'free':
        return this.toFree(state, target.at, nowMs);
      case 'site':
        return this.toSite(id, state, target.station, nowMs, speed);
      case 'exit':
        return this.toExit(id, state, nowMs, speed);
    }
  }

  private toRoute(id: string, state: TruckState, target: Extract<TruckTarget, { kind: 'route' }>, nowMs: number): void {
    const track = this.deps.routes.get(target.routeId);
    if (!track) return;
    if (state.mode !== 'route' || state.routeId !== target.routeId) {
      this.trucks.delete(id);
      this.create(target, nowMs);
      return;
    }
    state.estimated = target.estimated;
    const delta = target.distance - state.routeDistance;
    if (Math.abs(delta) < 1 || (delta < 0 && -delta < GPS_JITTER_M)) return;
    const from = routeDistanceNow(state, nowMs);
    const duration = clamp(nowMs - state.lastFixMs, GPS_MIN_MS, GPS_MAX_MS);
    state.motion = createMotion({
      points: slicePolyline(track.line, from, target.distance),
      startMs: nowMs,
      durationMs: duration,
      easing: 'linear',
    });
    state.routeFrom = from;
    state.routeDistance = target.distance;
    state.lastFixMs = nowMs;
  }

  private toFree(state: TruckState, at: LonLat, nowMs: number): void {
    const current = state.motion ? sampleMotion(state.motion, nowMs).at : state.at;
    state.mode = 'free';
    state.routeId = null;
    if (distanceM(current, at) < 2) return;
    state.motion = createMotion({ points: [current, at], startMs: nowMs, durationMs: clamp(nowMs - state.lastFixMs, GPS_MIN_MS, GPS_MAX_MS), easing: 'linear' });
    state.lastFixMs = nowMs;
  }

  private toSite(id: string, state: TruckState, station: Station, nowMs: number, speed: number): void {
    if (state.mode === 'site' && state.stationKey === station.key) return;
    const { router, site, routes } = this.deps;

    // Приезд с маршрута: по трассе до съезда, дальше — по проездам завода.
    if (state.mode === 'route' || state.mode === 'free') {
      const track = state.routeId ? routes.get(state.routeId) : undefined;
      const current = state.motion ? sampleMotion(state.motion, nowMs) : null;
      const at = current?.at ?? state.at;
      const junctionNode = site.slots.junctionNode;
      const junction = router.has(junctionNode) ? router.coord(junctionNode) : null;
      const distance = routeDistanceNow(state, nowMs);
      const beforeJunction = state.mode === 'route' && track && track.junctionDistance !== null && junction && distance < track.junctionDistance - 1;
      // До съезда — остаток трассы; уже на подъездной дороге (или вне маршрута рядом с заводом) — от ближайшего проезда.
      const routeTail = beforeJunction ? slicePolyline(track.line, distance, track.junctionDistance!) : junction && distanceM(at, junction) < 3_000 ? [at] : null;
      const start: PathStart = beforeJunction ? { at: junction, node: junctionNode, heading: true } : { at, node: null };
      const onSite = routeTail ? planSitePath(router, start, station) : null;
      if (!onSite || !routeTail) {
        this.trucks.delete(id);
        this.create({ kind: 'site', visitId: id, station }, nowMs);
        return;
      }
      const routeLen = polylineLength(routeTail);
      const siteLen = polylineLength(onSite.points);
      const routeTime = routeLen / (ROUTE_SPEED_MPS * speed);
      const siteTime = siteLen / (SITE_SPEED_MPS * speed);
      this.startSiteMotion(state, station, [...routeTail, ...onSite.points.slice(1)], [...routeTail.map(() => null), ...onSite.nodes.slice(1)], onSite.restNode, nowMs, clamp((routeTime + siteTime) * 1000, SITE_MIN_MS, ARRIVAL_MAX_MS), [
        { lengthM: routeLen, time: routeTime },
        { lengthM: siteLen, time: siteTime },
      ]);
      return;
    }

    const plan = planSitePath(router, this.startOf(state, nowMs), station);
    if (!plan) {
      this.trucks.delete(id);
      this.create({ kind: 'site', visitId: id, station }, nowMs);
      return;
    }
    const length = polylineLength(plan.points);
    this.startSiteMotion(state, station, plan.points, plan.nodes, plan.restNode, nowMs, clamp((length / (SITE_SPEED_MPS * speed)) * 1000, SITE_MIN_MS, SITE_MAX_MS));
  }

  private toExit(id: string, state: TruckState, nowMs: number, speed: number): void {
    if (state.mode === 'leaving') return;
    if (state.mode !== 'site') {
      this.trucks.delete(id);
      return;
    }
    const plan: PlannedPath | null = planNodeRoute(this.deps.router, this.startOf(state, nowMs), this.deps.site.slots.exitPath);
    if (!plan) {
      this.trucks.delete(id);
      return;
    }
    const length = polylineLength(plan.points);
    state.mode = 'leaving';
    state.stationKey = null;
    state.motionRestNode = plan.restNode;
    state.motion = createMotion({
      points: plan.points,
      nodes: plan.nodes,
      startMs: nowMs,
      durationMs: clamp((length / (SITE_SPEED_MPS * 1.6 * speed)) * 1000, SITE_MIN_MS, ARRIVAL_MAX_MS),
      easing: 'smooth',
    });
  }

  // ───────────────────────────── Вспомогательное ─────────────────────────────

  private startSiteMotion(
    state: TruckState,
    station: Station,
    points: readonly LonLat[],
    nodes: readonly (string | null)[],
    restNode: string,
    nowMs: number,
    durationMs: number,
    legs?: readonly { lengthM: number; time: number }[],
  ): void {
    state.mode = 'site';
    state.routeId = null;
    state.estimated = false;
    state.stationKey = station.key;
    state.motionRestNode = restNode;
    state.motion = createMotion({ points, nodes, startMs: nowMs, durationMs, easing: 'smooth', endHeading: station.headingDeg, legs });
  }

  /** Откуда планировать новый путь: с ходу — к ближайшей вершине впереди, со стоянки — от вершины отъезда. */
  private startOf(state: TruckState, nowMs: number): PathStart {
    if (state.motion) {
      const s = sampleMotion(state.motion, nowMs);
      if (!s.done) {
        const ahead = nextNodeAhead(state.motion, s.distance);
        if (ahead) return { at: s.at, node: ahead.node, heading: true, lead: ahead.lead };
        return { at: s.at, node: state.motionRestNode ?? state.restNode };
      }
      state.at = s.at;
      state.restNode = state.motionRestNode ?? state.restNode;
    }
    return { at: state.at, node: state.restNode };
  }

  /** Вершина отъезда для машины, сразу поставленной на место: как если бы она приехала от съезда. */
  private canonicalRest(station: Station): string | null {
    const cached = this.restCache.get(station.key);
    if (cached) return cached;
    const { router, site } = this.deps;
    const junction = site.slots.junctionNode;
    if (!router.has(junction)) return null;
    const plan = planSitePath(router, { at: router.coord(junction), node: junction, heading: true }, station);
    if (!plan) return null;
    this.restCache.set(station.key, plan.restNode);
    return plan.restNode;
  }
}

function clamp(x: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, x));
}

function polylineLength(points: readonly LonLat[]): number {
  let total = 0;
  for (let i = 1; i < points.length; i++) total += distanceM(points[i - 1]!, points[i]!);
  return total;
}

/**
 * Где машина на маршруте сейчас, м от начала. Линия движения — вырезанный кусок маршрута
 * от routeFrom до routeDistance, поэтому пройденное по ней переводим обратно в метры маршрута.
 */
function routeDistanceNow(state: TruckState, nowMs: number): number {
  if (!state.motion) return state.routeDistance;
  const travelled = sampleMotion(state.motion, nowMs).distance;
  return state.routeDistance >= state.routeFrom ? state.routeFrom + travelled : state.routeFrom - travelled;
}
