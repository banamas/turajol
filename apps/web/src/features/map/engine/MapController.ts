/**
 * Владелец карты MapLibre: стиль, данные слоёв, анимация машин, выбор, камера.
 * Живёт вне React — компонент только передаёт ему данные, поэтому сотня машин и живой вес
 * не вызывают перерисовок React; анимация идёт через requestAnimationFrame и только пока кто-то едет.
 */
import type { AlertDTO, GateStateDTO, Lang, MaterialDTO, RouteDTO, ScaleStateDTO, SiteDTO, SiteFeature, SiteFeatureKind, SupplierDTO, VisitDTO } from '@tz/shared';
import type { Feature, FeatureCollection, LineString, Point } from 'geojson';
import { Map as MapLibreMap, NavigationControl, Popup, ScaleControl, type GeoJSONSource, type MapGeoJSONFeature, type MapMouseEvent, type PaddingOptions } from 'maplibre-gl';
import type { LonLat } from '../geo/geodesy';
import { bearingDeg } from '../geo/geodesy';
import { SiteRouter } from '../site/router';
import { computeStations, type Station } from '../site/stations';
import { TruckAnimator } from '../trucks/animator';
import { buildRouteTracks, type RouteTrack } from '../trucks/routeTracks';
import { alertSeverityByVisit, TRUCK_TONE_RANK, truckTone, type OutlookSettings, type TruckTone } from '../trucks/style';
import { buildTargets } from '../trucks/targets';
import { AutoFrame } from './autoFrame';
import { fitPitched } from './camera';
import { createIcon } from './icons';
import { CLUSTER_LAYER, OBJECT_LAYERS, overlayLayers, ROUTE_LAYERS, SELECTED_ROUTE_LAYERS, SELECTED_TRUCK_LAYERS, SOURCE, TRUCK_CLICK_LAYERS } from './layers';
import { indexSite, liveFeatureStates, liveLabels, type LiveTexts, type SiteIndex } from './liveData';
import { sitePalette, type BaseLayer, type MapTheme } from './palette';
import { ensurePmtilesProtocol } from './protocol';
import { buildLaneLabels, buildSiteCollection } from './siteData';
import { buildStyle, isLayerVisible, type OverlayToggles, type StyleData } from './style';
import { buildTwinGround, buildVolumes } from './twin';
import { cabVariant, VEHICLE_KIND, type VehicleKind } from './vehicles';

/** Объект генплана, по которому щёлкнули. */
export interface MapObjectRef {
  readonly featureId: string;
  readonly kind: SiteFeatureKind;
  readonly pointId: string | null;
  readonly materialId: string | null;
  readonly lane: string | null;
  readonly name: string;
}

/** Края карты, закрытые панелями, px. */
export type MapInsets = Partial<PaddingOptions>;

export interface MapEvents {
  onTruckClick?(visitId: string): void;
  onObjectClick?(target: MapObjectRef, at: LonLat): void;
  onRouteClick?(routeId: string, at: LonLat): void;
  onBackgroundClick?(): void;
  /** Курсор над картой (null — ушёл с карты). */
  onPointer?(at: LonLat | null): void;
  /** Слежение за машиной прекратилось (пользователь сдвинул карту). */
  onFollowEnd?(): void;
}

export interface MapTexts extends LiveTexts {
  plate(plate: string): string;
  /** «32 км · 45 мин» под точкой отправления. */
  originFacts(lengthKm: number, minutes: number): string;
}

export interface TruckInput {
  readonly visits: readonly VisitDTO[];
  readonly alerts: readonly AlertDTO[];
  readonly scales: Readonly<Record<string, ScaleStateDTO | undefined>>;
  readonly gates: readonly GateStateDTO[];
  readonly settings: OutlookSettings;
  /** Ускорение демо-часов (машины едут быстрее при ×10). */
  readonly clockSpeed: number;
}

export interface MapControllerOptions {
  readonly container: HTMLElement;
  readonly site: SiteDTO;
  readonly routes: readonly RouteDTO[];
  readonly suppliers: readonly SupplierDTO[];
  readonly materials: readonly MaterialDTO[];
  readonly theme: MapTheme;
  readonly lang: Lang;
  readonly base: BaseLayer;
  readonly overlays: OverlayToggles;
  /** Подсказки кнопок MapLibre на языке интерфейса. */
  readonly locale: Record<string, string>;
  readonly texts: MapTexts;
  /** Текущее время завода. */
  readonly plantNow: () => number;
  readonly events: MapEvents;
}

/** Кадр не чаще 30 раз в секунду: глазу хватает, а GeoJSON-источник не захлёбывается. */
const FRAME_MS = 33;
/** Раз в 2 с пересчитываем места: «у шлагбаума 45 с» зависит от времени, а не от событий. */
const RECOMPUTE_MS = 2_000;
/** Наклон камеры «К заводу» в 3D: видно и высоту цехов, и всю территорию. */
const PITCH_3D = 55;
/** Угол камеры «К заводу» в 3D относительно подъездной дороги, градусы (0 — точно вдоль дороги). */
const PLANT_VIEW_ANGLE = 45;
const CLICK_TOLERANCE_PX = 6;
/** Поля вокруг завода в кадре «К заводу», px. */
const PLANT_PADDING_PX = 28;
/** Приближение к машине: на заводе — так, чтобы был виден её номер и соседи; на трассе — участок дороги. */
const TRUCK_ZOOM_SITE = 17.8;
const TRUCK_ZOOM_ROUTE = 13;
const NO_INSETS: Required<PaddingOptions> = { top: 0, right: 0, bottom: 0, left: 0 };

const EMPTY: FeatureCollection = { type: 'FeatureCollection', features: [] };

interface TruckAttrs {
  readonly tone: TruckTone;
  readonly plate: string;
  readonly rank: number;
  readonly kind: VehicleKind;
  /** Цвет кабины — по номеру, одна машина всегда одного цвета. */
  readonly variant: number;
}

const DEFAULT_ATTRS: TruckAttrs = { tone: 'done', plate: '', rank: TRUCK_TONE_RANK.done, kind: 'tipper', variant: 0 };

export class MapController {
  readonly map: MapLibreMap;
  private readonly router: SiteRouter;
  private readonly tracks: ReadonlyMap<string, RouteTrack>;
  private readonly animator: TruckAnimator;
  private readonly index: SiteIndex;
  private readonly suppliers: ReadonlyMap<string, SupplierDTO>;
  private readonly materialPoints: ReadonlyMap<string, string>;
  private readonly data: { -readonly [K in keyof StyleData]: StyleData[K] };

  private theme: MapTheme;
  private lang: Lang;
  private base: BaseLayer;
  private overlays: OverlayToggles;
  private texts: MapTexts;
  private events: MapEvents;

  private input: TruckInput | null = null;
  private stations: ReadonlyMap<string, Station> = new Map();
  private stalls: ReadonlyMap<string, number> = new Map();
  private holdSpots: ReadonlyMap<string, number> = new Map();
  private attrs = new Map<string, TruckAttrs>();
  private featureStates = new Map<string, Record<string, unknown>>();

  private insets: Required<PaddingOptions> = NO_INSETS;
  /**
   * Слои стиля созданы (после style.load). Не isStyleLoaded(): та ложна, пока грузится хоть одна плитка
   * (снимок грузится постоянно) — и выбор машины, и переключатели слоёв молча пропускались бы.
   */
  private styleReady = false;
  private selectedTruck: string | null = null;
  private selectedRoute: string | null = null;
  private followId: string | null = null;
  private raf: number | null = null;
  private lastFrame = 0;
  private recomputeTimer: number;
  /** Последние отправленные в карту живые подписи (JSON): одинаковые повторно не загружаем. */
  private lastLiveJson = '';
  private hoverRaf: number | null = null;
  private destroyed = false;
  /** Кадр «завод целиком» держится, пока камеру не тронули (autoFrame.ts). */
  private readonly autoFrame = new AutoFrame();

  constructor(private readonly options: MapControllerOptions) {
    ensurePmtilesProtocol();
    const { site } = options;
    this.theme = options.theme;
    this.lang = options.lang;
    this.base = options.base;
    this.overlays = options.overlays;
    this.texts = options.texts;
    this.events = options.events;
    this.router = new SiteRouter(site);
    this.tracks = new Map(buildRouteTracks(options.routes, site, this.router).map((t) => [t.id, t]));
    this.animator = new TruckAnimator({ site, router: this.router, routes: this.tracks });
    this.suppliers = new Map(options.suppliers.map((s) => [s.id, s]));
    this.materialPoints = new Map(options.materials.map((m) => [m.id, m.pointId]));
    this.index = indexSite(site, (f) => this.featureName(f));
    const materialColors = new Map(options.materials.map((m) => [m.id, m.color]));
    const volumes = buildVolumes(site, (id) => materialColors.get(id));
    this.data = {
      site: buildSiteCollection(site, this.lang, options.materials),
      siteLabels: buildLaneLabels(site, this.lang),
      siteLive: EMPTY,
      siteTwin: buildTwinGround(site, volumes),
      site3d: volumes,
      routes: this.routeCollection(),
      origins: this.originCollection(),
      trucks: EMPTY,
    };
    this.data.siteLive = this.buildLive();
    this.lastLiveJson = JSON.stringify(this.data.siteLive);

    this.map = new MapLibreMap({
      container: options.container,
      style: this.style(),
      center: site.center,
      zoom: 15,
      attributionControl: false,
      locale: options.locale,
      maxPitch: 70,
      minZoom: 4,
      maxZoom: 19.8,
      fadeDuration: 120,
      dragRotate: true,
      pitchWithRotate: true,
    });
    this.map.addControl(new NavigationControl({ visualizePitch: true, showCompass: true, showZoom: true }), 'top-right');
    this.map.addControl(new ScaleControl({ unit: 'metric', maxWidth: 140 }), 'bottom-left');
    this.map.on('styleimagemissing', (e) => this.addIcon(e.id));
    this.map.on('style.load', () => {
      this.styleReady = true;
      this.reapplyState();
      // Схема загрузилась (во вкладке, открытой в фоне, — когда её показали): кадр по нынешнему размеру.
      this.frameInitialView();
    });
    this.map.on('click', (e) => this.handleClick(e));
    this.map.on('mousemove', (e) => this.handleHover(e));
    this.map.on('mouseout', () => this.events.onPointer?.(null));
    this.map.on('dragstart', () => {
      if (this.followId === null) return;
      this.followId = null;
      this.events.onFollowEnd?.();
    });
    // Пользователь сам повёл камеру — начальный кадр больше не держим. Колесо мыши в MapLibre двигает
    // камеру без originalEvent у movestart, поэтому слушаем и сами жесты.
    const userCamera = (e: { originalEvent?: unknown }) => {
      if (e.originalEvent) this.autoFrame.release();
    };
    for (const name of ['movestart', 'zoomstart', 'rotatestart', 'pitchstart'] as const) this.map.on(name, userCamera);
    for (const name of ['wheel', 'dragstart', 'dblclick'] as const) this.map.on(name, () => this.autoFrame.release());
    // Карта могла родиться в скрытой или ещё не размеченной панели (размер 0), а панели экрана могут
    // поменять её размер позже — кадр «завод целиком» пересчитывается, пока камеру не тронули.
    this.map.on('resize', () => this.frameInitialView());
    document.addEventListener('visibilitychange', this.onVisibility);
    this.recomputeTimer = window.setInterval(() => this.recompute(), RECOMPUTE_MS);
    // Начальный вид — завод целиком, повёрнутый вдоль подъездной дороги.
    this.frameInitialView();
  }

  /** Ставит кадр «К заводу» по нынешнему размеру контейнера — пока камеру никто не двигал. */
  private frameInitialView(): void {
    if (this.destroyed) return;
    const container = this.map.getContainer();
    if (!this.autoFrame.shouldFrame(container.clientWidth, container.clientHeight)) return;
    this.flyToPlant(0);
  }

  /**
   * Вкладку показали (ссылка «Смотрите: диспетчер» могла открыть её в фоне): браузер не рисует фоновые
   * вкладки, поэтому просим кадр сразу и, если камеру ещё не трогали, ставим завод в кадр заново.
   */
  private readonly onVisibility = (): void => {
    if (document.visibilityState !== 'visible' || this.destroyed) return;
    this.map.triggerRepaint();
    this.frameInitialView();
  };

  /** Камеру повела команда экрана («показать машину», «все подъезды»…) — начальный кадр больше не держим. */
  private releaseAutoFrame(): void {
    this.autoFrame.release();
  }

  destroy(): void {
    this.destroyed = true;
    document.removeEventListener('visibilitychange', this.onVisibility);
    if (this.raf !== null) cancelAnimationFrame(this.raf);
    if (this.hoverRaf !== null) cancelAnimationFrame(this.hoverRaf);
    window.clearInterval(this.recomputeTimer);
    this.map.remove();
  }

  // ───────────────────────────── Настройки вида ─────────────────────────────

  setEvents(events: MapEvents): void {
    this.events = events;
  }

  setTexts(texts: MapTexts): void {
    this.texts = texts;
    this.data.origins = this.originCollection();
    this.setSource(SOURCE.origins, this.data.origins);
    this.refreshLive();
    this.rebuildTruckAttrs();
    this.renderTrucks(performance.now());
  }

  setAppearance(theme: MapTheme, lang: Lang, base: BaseLayer): void {
    if (theme === this.theme && lang === this.lang && base === this.base) return;
    const langChanged = lang !== this.lang;
    this.theme = theme;
    this.lang = lang;
    this.base = base;
    if (langChanged) {
      this.data.site = buildSiteCollection(this.options.site, lang, this.options.materials);
      this.data.siteLabels = buildLaneLabels(this.options.site, lang);
    }
    // Цвета живых подписей зависят от подложки (на снимке — светлые). Источник новой схемы создаётся с ними.
    this.data.siteLive = this.buildLive();
    this.lastLiveJson = JSON.stringify(this.data.siteLive);
    this.styleReady = false;
    this.map.setStyle(this.style(), { diff: false });
  }

  /**
   * Какие края карты закрыты панелями (нижний лист на телефоне): «К заводу», «показать машину»
   * и слежение ставят цель в середину видимой части, а не под панель.
   */
  setInsets(insets: MapInsets): void {
    const next = { ...NO_INSETS, ...insets };
    const prev = this.insets;
    if (next.top === prev.top && next.right === prev.right && next.bottom === prev.bottom && next.left === prev.left) return;
    this.insets = next;
    this.map.easeTo({ padding: next, duration: 300 });
  }

  setOverlays(overlays: OverlayToggles): void {
    const was3d = this.overlays.buildings3d;
    this.overlays = overlays;
    if (!this.styleReady) return;
    for (const layer of overlayLayers({ palette: sitePalette(this.theme, this.base), lat: this.options.site.center[1], base: this.base })) {
      if (this.map.getLayer(layer.spec.id)) this.map.setLayoutProperty(layer.spec.id, 'visibility', isLayerVisible(layer, overlays) ? 'visible' : 'none');
    }
    if (overlays.buildings3d === was3d) return;
    // Камеру ещё не трогали — кадр «завод целиком» с новым наклоном; иначе только меняем наклон.
    if (this.autoFrame.holding) this.flyToPlant(700);
    else this.map.easeTo({ pitch: overlays.buildings3d ? PITCH_3D : 0, duration: 700 });
  }

  // ───────────────────────────── Машины и живые данные ─────────────────────────────

  updateTrucks(input: TruckInput): void {
    this.input = input;
    this.recompute();
  }

  /** Где машина сейчас на карте (для «показать» и «следить»). */
  positionOf(visitId: string): LonLat | null {
    return this.animator.positionOf(visitId);
  }

  isOnMap(visitId: string): boolean {
    return this.animator.has(visitId);
  }

  /** Место машины на территории (машино-место, очередь, платформа…) или null, если она не на заводе. */
  stationOf(visitId: string): Station | null {
    return this.stations.get(visitId) ?? null;
  }

  private recompute(): void {
    const input = this.input;
    if (!input || this.destroyed) return;
    const result = computeStations({
      site: this.options.site,
      visits: input.visits,
      scales: input.scales,
      materialPoint: (materialId) => this.materialPoints.get(materialId) ?? null,
      now: this.options.plantNow(),
      stalls: this.stalls,
      holdSpots: this.holdSpots,
    });
    this.stations = result.stations;
    this.stalls = result.stalls;
    this.holdSpots = result.holdSpots;
    const targets = buildTargets({ visits: input.visits, stations: result.stations, routes: this.tracks, suppliers: this.suppliers });
    this.animator.update(targets, performance.now(), input.clockSpeed);
    this.rebuildTruckAttrs();
    this.refreshLive();
    this.kick();
  }

  private rebuildTruckAttrs(): void {
    const input = this.input;
    if (!input) return;
    const severity = alertSeverityByVisit(input.alerts);
    const attrs = new Map<string, TruckAttrs>();
    for (const visit of input.visits) {
      const tone = truckTone(visit, severity.get(visit.id), input.settings);
      attrs.set(visit.id, {
        tone,
        plate: this.texts.plate(visit.plate),
        rank: TRUCK_TONE_RANK[tone],
        kind: VEHICLE_KIND[visit.vehicleType] ?? 'tipper',
        variant: cabVariant(visit.plate),
      });
    }
    this.attrs = attrs;
  }

  private refreshLive(): void {
    const input = this.input;
    const states = liveFeatureStates(
      {
        index: this.index,
        stations: this.stations,
        scales: input?.scales ?? {},
        gate: input?.gates[0],
        visitById: (id) => input?.visits.find((v) => v.id === id),
      },
      (i) => this.options.site.slots.parking[i]?.id ?? null,
    );
    for (const [fid, state] of states) this.setFeatureState(fid, state);
    const live = this.buildLive();
    // Тики весов и пересчёт мест почти всегда дают те же подписи — без setData воркер их не перекладывает.
    const json = JSON.stringify(live);
    if (json === this.lastLiveJson) return;
    this.lastLiveJson = json;
    this.data.siteLive = live;
    this.setSource(SOURCE.siteLive, live);
  }

  private buildLive(): FeatureCollection {
    const input = this.input;
    return liveLabels({
      index: this.index,
      stations: this.stations,
      scales: input?.scales ?? {},
      gate: input?.gates[0],
      visitById: (id) => input?.visits.find((v) => v.id === id),
      siteCenter: this.options.site.center,
      texts: this.texts,
      palette: sitePalette(this.theme, this.base),
    });
  }

  private setFeatureState(fid: string, state: Record<string, unknown>): void {
    const prev = this.featureStates.get(fid);
    if (prev && Object.entries(state).every(([k, v]) => prev[k] === v)) return;
    this.featureStates.set(fid, { ...prev, ...state });
    if (this.styleReady && this.map.getSource(SOURCE.site)) this.map.setFeatureState({ source: SOURCE.site, id: fid }, state);
  }

  // ───────────────────────────── Анимация ─────────────────────────────

  private kick(): void {
    if (this.raf === null && !this.destroyed) this.raf = requestAnimationFrame(this.loop);
  }

  private readonly loop = (): void => {
    this.raf = null;
    const now = performance.now();
    const animating = this.animator.isAnimating(now);
    if (now - this.lastFrame >= FRAME_MS || !animating) {
      this.renderTrucks(now);
      this.followTick();
    }
    if (animating) this.kick();
  };

  private renderTrucks(nowMs: number): void {
    this.lastFrame = nowMs;
    const frames = this.animator.frames(nowMs);
    const features: Feature<Point>[] = [];
    for (const frame of frames) {
      const attrs = this.attrs.get(frame.id) ?? DEFAULT_ATTRS;
      features.push({
        type: 'Feature',
        geometry: { type: 'Point', coordinates: [frame.at[0], frame.at[1]] },
        properties: {
          id: frame.id,
          tone: attrs.tone,
          plate: attrs.plate,
          rank: attrs.rank,
          kind: attrs.kind,
          variant: attrs.variant,
          heading: frame.heading,
          estimated: frame.estimated,
        },
      });
    }
    this.data.trucks = { type: 'FeatureCollection', features };
    this.setSource(SOURCE.trucks, this.data.trucks);
  }

  private followTick(): void {
    // Пока камера плавно летит к машине (приближение), не перебиваем её прыжками.
    if (this.followId === null || this.map.isEasing()) return;
    const at = this.animator.positionOf(this.followId);
    if (at) this.map.jumpTo({ center: at });
  }

  // ───────────────────────────── Выбор и камера ─────────────────────────────

  selectTruck(visitId: string | null): void {
    this.selectedTruck = visitId;
    this.applySelection();
  }

  selectRoute(routeId: string | null): void {
    this.selectedRoute = routeId;
    this.applySelection();
  }

  follow(visitId: string | null): void {
    this.followId = visitId;
    if (visitId) {
      this.releaseAutoFrame();
      const at = this.animator.positionOf(visitId);
      if (at) this.map.easeTo({ center: at, zoom: Math.max(this.map.getZoom(), this.isOnSite(at) ? 17 : TRUCK_ZOOM_ROUTE), padding: this.insets, duration: 600 });
    }
    this.kick();
  }

  /** «К заводу»: территория целиком, вдоль подъездной дороги; в 3D — с наклоном ~55°, видна высота цехов. */
  flyToPlant(duration = 1200, bearingOverride?: number): void {
    const pitch = this.overlays.buildings3d ? PITCH_3D : 0;
    const camera = this.plantCamera(bearingOverride ?? this.plantBearing(pitch));
    if (!camera) return;
    const fit = fitPitched(this.map, this.plantPoints(), camera, {
      bearing: camera.bearing,
      pitch,
      margin: PLANT_PADDING_PX,
      insets: this.insets,
      maxZoom: 18,
      headroom: pitch > 0 ? 0.05 : 0,
    });
    this.map.easeTo({ ...fit, padding: this.insets, duration });
  }

  /** Что должно войти в кадр «К заводу»: территория и стоянка (без зоны прибытия и длинной подъездной дороги). */
  private plantPoints(): LonLat[] {
    return this.options.site.features
      .filter((f) => f.properties.kind !== 'geofence' && f.properties.kind !== 'access_road')
      .flatMap((f) => (f.geometry.type === 'Point' ? [f.geometry.coordinates] : f.geometry.type === 'LineString' ? f.geometry.coordinates : f.geometry.coordinates.flat()));
  }

  /**
   * Камера «завод целиком» с поворотом вдоль подъездной дороги. fitBounds MapLibre вписывает
   * прямоугольник по широте/долготе, и повёрнутый завод выходит мелким — считаем охват сами
   * в повёрнутых экранных осях.
   */
  private plantCamera(bearing: number): { center: LonLat; zoom: number; bearing: number } | null {
    const { site } = this.options;
    const points = this.plantPoints();
    if (points.length === 0) return null;
    const [lon0, lat0] = site.center;
    const kx = Math.cos((lat0 * Math.PI) / 180) * 111_320;
    const ky = 110_574;
    const b = (bearing * Math.PI) / 180;
    // Экранные оси при повороте карты на bearing: «вправо» и «вверх» в метрах на восток/север.
    const right = [Math.cos(b), -Math.sin(b)] as const;
    const up = [Math.sin(b), Math.cos(b)] as const;
    let minR = Infinity;
    let maxR = -Infinity;
    let minU = Infinity;
    let maxU = -Infinity;
    for (const [lon, lat] of points) {
      const e = (lon - lon0) * kx;
      const n = (lat - lat0) * ky;
      const r = e * right[0] + n * right[1];
      const u = e * up[0] + n * up[1];
      minR = Math.min(minR, r);
      maxR = Math.max(maxR, r);
      minU = Math.min(minU, u);
      maxU = Math.max(maxU, u);
    }
    const midR = (minR + maxR) / 2;
    const midU = (minU + maxU) / 2;
    const e = midR * right[0] + midU * up[0];
    const n = midR * right[1] + midU * up[1];
    const canvas = this.map.getContainer();
    const width = Math.max(200, canvas.clientWidth - 2 * PLANT_PADDING_PX);
    const height = Math.max(200, canvas.clientHeight - 2 * PLANT_PADDING_PX);
    const metersPerPixelZ0 = (40_075_016.686 * Math.cos((lat0 * Math.PI) / 180)) / 512;
    const zoom = Math.log2(Math.min((width * metersPerPixelZ0) / (maxR - minR), (height * metersPerPixelZ0) / (maxU - minU)));
    return { center: [lon0 + e / kx, lat0 + n / ky], zoom: Math.min(18, zoom), bearing };
  }

  /** Все подъезды: маршруты от погрузки до завода целиком. */
  flyToRegion(): void {
    this.releaseAutoFrame();
    const points: LonLat[] = [this.options.site.bounds[0], this.options.site.bounds[1]];
    for (const track of this.tracks.values()) points.push(...track.display);
    const lons = points.map((p) => p[0]);
    const lats = points.map((p) => p[1]);
    this.map.fitBounds(
      [
        [Math.min(...lons), Math.min(...lats)],
        [Math.max(...lons), Math.max(...lats)],
      ],
      { padding: this.paddedBy(60), bearing: 0, pitch: 0, duration: 1400 },
    );
  }

  flyTo(at: LonLat, zoom: number): void {
    this.releaseAutoFrame();
    this.map.flyTo({ center: at, zoom: Math.max(this.map.getZoom(), zoom), padding: this.insets, duration: 1200, essential: true });
  }

  flyToTruck(visitId: string): boolean {
    const at = this.animator.positionOf(visitId);
    if (!at) return false;
    this.flyTo(at, this.isOnSite(at) ? TRUCK_ZOOM_SITE : TRUCK_ZOOM_ROUTE);
    return true;
  }

  /** Поля fitBounds с учётом закрытых панелями краёв. */
  private paddedBy(px: number): Required<PaddingOptions> {
    const i = this.insets;
    return { top: i.top + px, right: i.right + px, bottom: i.bottom + px, left: i.left + px };
  }

  /** Маршрут целиком в кадре. */
  flyToRoute(routeId: string): void {
    const track = this.tracks.get(routeId);
    if (!track) return;
    this.releaseAutoFrame();
    const lons = track.display.map((p) => p[0]);
    const lats = track.display.map((p) => p[1]);
    this.map.fitBounds(
      [
        [Math.min(...lons), Math.min(...lats)],
        [Math.max(...lons), Math.max(...lats)],
      ],
      { padding: this.paddedBy(80), bearing: 0, pitch: 0, duration: 1200 },
    );
  }

  /** Центр объекта генплана (весы, место разгрузки, стоянка…) по pointId или id объекта. */
  objectCenter(idOrPoint: string): LonLat | null {
    const feature = this.options.site.features.find((f) => f.id === idOrPoint || (f.properties.pointId === idOrPoint && f.geometry.type === 'Polygon'));
    if (!feature) return null;
    const geometry = feature.geometry;
    if (geometry.type === 'Point') return geometry.coordinates;
    const ring = geometry.type === 'Polygon' ? geometry.coordinates[0]! : geometry.coordinates;
    const lon = ring.reduce((s, p) => s + p[0], 0) / ring.length;
    const lat = ring.reduce((s, p) => s + p[1], 0) / ring.length;
    return [lon, lat];
  }

  /**
   * Всплывающая карточка у точки карты; содержимое — DOM-узел (в него рисует React через портал).
   * Через контроллер, чтобы MapLibre грузился только вместе с картой (отдельным куском сборки).
   */
  openPopup(at: LonLat, content: HTMLElement, onClose: () => void): { setLngLat(at: LonLat): void; remove(): void } {
    const popup = new Popup({ closeButton: true, closeOnClick: false, maxWidth: '340px', offset: 14, focusAfterOpen: false })
      .setDOMContent(content)
      .setLngLat(at)
      .addTo(this.map);
    popup.on('close', onClose);
    return {
      setLngLat: (next) => void popup.setLngLat(next),
      remove: () => {
        popup.off('close', onClose);
        popup.remove();
      },
    };
  }

  routeTrack(routeId: string): RouteTrack | undefined {
    return this.tracks.get(routeId);
  }

  private isOnSite(at: LonLat): boolean {
    const [[w, s], [e, n]] = this.options.site.bounds;
    return at[0] >= w && at[0] <= e && at[1] >= s && at[1] <= n;
  }

  /**
   * Поворот карты от подъездной дороги. В 3D на широком экране камера смотрит на завод «с подъезда» под углом
   * PLANT_VIEW_ANGLE к дороге: дорога входит в кадр слева снизу, стоянка и КПП ближе, цеха за ними, и
   * вытянутая территория ложится по диагонали экрана — так она крупнее всего. Сверху (2D) дорога идёт
   * слева направо. На высоком экране (телефон) — вдоль дороги, снизу вверх.
   */
  private plantBearing(pitch: number): number {
    const axis = bearingDeg(this.options.site.junction, this.options.site.gate);
    const canvas = this.map.getContainer();
    if (canvas.clientHeight > canvas.clientWidth * 1.1) return Math.round(axis);
    return Math.round(axis - (pitch > 0 ? PLANT_VIEW_ANGLE : 90));
  }

  // ───────────────────────────── Стиль ─────────────────────────────

  private style() {
    return buildStyle({
      origin: window.location.origin,
      theme: this.theme,
      labelLang: this.lang === 'en' ? 'en' : 'ru',
      base: this.base,
      overlays: this.overlays,
      lat: this.options.site.center[1],
      data: this.data,
    });
  }

  /** После смены стиля (тема, язык, спутник): выбор, состояния объектов. */
  private reapplyState(): void {
    // Пока грузилась новая схема, подписи могли смениться (смена языка: setTexts идёт сразу за setStyle,
    // а источников ещё нет) — схема создана со старыми данными, отдаём текущие.
    this.setSource(SOURCE.origins, this.data.origins);
    this.setSource(SOURCE.siteLive, this.data.siteLive);
    for (const [fid, state] of this.featureStates) this.map.setFeatureState({ source: SOURCE.site, id: fid }, state);
    this.applySelection();
    this.setOverlays(this.overlays);
  }

  private applySelection(): void {
    if (!this.styleReady) return;
    for (const id of SELECTED_TRUCK_LAYERS) if (this.map.getLayer(id)) this.map.setFilter(id, ['==', ['get', 'id'], this.selectedTruck ?? '']);
    for (const id of SELECTED_ROUTE_LAYERS) if (this.map.getLayer(id)) this.map.setFilter(id, ['==', ['get', 'id'], this.selectedRoute ?? '']);
  }

  private setSource(id: string, data: FeatureCollection): void {
    const source = this.map.getSource<GeoJSONSource>(id);
    source?.setData(data);
  }

  private addIcon(id: string): void {
    if (this.map.hasImage(id)) return;
    const icon = createIcon(id);
    if (!icon) return;
    this.map.addImage(
      id,
      { width: icon.width, height: icon.height, data: icon.data },
      { pixelRatio: icon.pixelRatio, stretchX: icon.stretchX, stretchY: icon.stretchY, content: icon.content },
    );
  }

  private featureName(f: SiteFeature): string {
    const name = f.properties.name;
    return name ? name[this.lang] || name.ru : '';
  }

  private routeCollection(): FeatureCollection<LineString> {
    return {
      type: 'FeatureCollection',
      features: [...this.tracks.values()].map((track) => ({
        type: 'Feature',
        geometry: { type: 'LineString', coordinates: track.display.map((p) => [p[0], p[1]]) },
        properties: { id: track.id, name: track.name },
      })),
    };
  }

  private originCollection(): FeatureCollection<Point> {
    const byRoute = new Map(this.options.suppliers.filter((s) => s.routeId).map((s) => [s.routeId!, s]));
    return {
      type: 'FeatureCollection',
      features: [...this.tracks.values()].map((track) => {
        const supplier = byRoute.get(track.id);
        return {
          type: 'Feature',
          geometry: { type: 'Point', coordinates: [track.origin[0], track.origin[1]] },
          properties: {
            id: track.id,
            name: supplier?.name ?? track.name,
            kind: supplier?.kind ?? 'supplier',
            facts: this.texts.originFacts(track.lengthKm, track.typicalMinutes),
          },
        };
      }),
    };
  }

  // ───────────────────────────── Мышь ─────────────────────────────

  private query(e: MapMouseEvent, layers: readonly string[]): MapGeoJSONFeature[] {
    const existing = layers.filter((id) => this.map.getLayer(id) && this.map.getLayoutProperty(id, 'visibility') !== 'none');
    if (existing.length === 0) return [];
    const { x, y } = e.point;
    return this.map.queryRenderedFeatures(
      [
        [x - CLICK_TOLERANCE_PX, y - CLICK_TOLERANCE_PX],
        [x + CLICK_TOLERANCE_PX, y + CLICK_TOLERANCE_PX],
      ],
      { layers: existing },
    );
  }

  private handleClick(e: MapMouseEvent): void {
    const at: LonLat = [e.lngLat.lng, e.lngLat.lat];
    const cluster = this.query(e, [CLUSTER_LAYER])[0];
    if (cluster) {
      this.expandCluster(Number(cluster.properties.cluster_id), at);
      return;
    }
    const trucks = this.query(e, TRUCK_CLICK_LAYERS);
    if (trucks.length > 0) {
      const best = [...trucks].sort((a, b) => Number(b.properties.rank ?? 0) - Number(a.properties.rank ?? 0))[0]!;
      this.events.onTruckClick?.(String(best.properties.id));
      return;
    }
    const objects = this.query(e, OBJECT_LAYERS);
    const object = this.pickObject(objects);
    if (object) {
      this.events.onObjectClick?.(object, at);
      return;
    }
    const routes = this.query(e, ROUTE_LAYERS);
    if (routes.length > 0) {
      this.events.onRouteClick?.(String(routes[0]!.properties.id), at);
      return;
    }
    this.events.onBackgroundClick?.();
  }

  /** Щелчок по кружку с числом машин — приблизить так, чтобы они разошлись. */
  private expandCluster(clusterId: number, at: LonLat): void {
    const source = this.map.getSource<GeoJSONSource>(SOURCE.trucks);
    if (!source) return;
    source
      .getClusterExpansionZoom(clusterId)
      .then((zoom) => this.map.easeTo({ center: at, zoom: zoom + 0.5, padding: this.insets, duration: 700 }))
      .catch((error: unknown) => console.warn('[map] кластер не раскрылся', error));
  }

  /** Из нескольких объектов под курсором — самый «рабочий»: шлагбаум и весы важнее здания. */
  private pickObject(features: readonly MapGeoJSONFeature[]): MapObjectRef | null {
    const priority: readonly SiteFeatureKind[] = ['barrier', 'camera', 'weighbridge', 'bay', 'hold_area', 'stall', 'parking', 'stockpile', 'gatehouse', 'building', 'silo', 'stack'];
    let best: { ref: MapObjectRef; rank: number } | null = null;
    for (const f of features) {
      const fid = String(f.properties.fid ?? f.id ?? '');
      const feature = this.options.site.features.find((x) => x.id === fid);
      if (!feature) continue;
      const kind = feature.properties.kind === 'stall' ? 'parking' : feature.properties.kind;
      const resolved = feature.properties.kind === 'stall' ? (this.options.site.features.find((x) => x.properties.kind === 'parking') ?? feature) : feature;
      const rank = priority.indexOf(kind);
      if (rank < 0 || (best && rank >= best.rank)) continue;
      best = {
        rank,
        ref: {
          featureId: resolved.id,
          kind: resolved.properties.kind,
          pointId: resolved.properties.pointId,
          materialId: resolved.properties.materialId,
          lane: resolved.properties.lane,
          name: this.featureName(resolved),
        },
      };
    }
    return best?.ref ?? null;
  }

  private handleHover(e: MapMouseEvent): void {
    this.events.onPointer?.([e.lngLat.lng, e.lngLat.lat]);
    if (this.hoverRaf !== null) return;
    this.hoverRaf = requestAnimationFrame(() => {
      this.hoverRaf = null;
      if (this.destroyed) return;
      const interactive = this.query(e, [CLUSTER_LAYER, ...TRUCK_CLICK_LAYERS, ...ROUTE_LAYERS, ...OBJECT_LAYERS]).length > 0;
      this.map.getCanvas().style.cursor = interactive ? 'pointer' : '';
    });
  }
}
