/**
 * Карта рейса водителя — тот же движок, что у диспетчера (features/map): MapLibre, офлайн-подложка OSM,
 * спутник при интернете, цифровой двойник завода и спрайты машин. Свои здесь только слои рейса:
 * маршрут с обводкой (пройденное серым), путь по территории, подсветка цели и своего машино-места,
 * метки поверх карты — и камера «как в навигаторе».
 *
 * Живёт вне React: компонент создаёт контроллер один раз и передаёт ему сцену (tripScene.ts).
 * Анимация машины — requestAnimationFrame, только пока она едет; всё снимается в destroy().
 */
import type { Lang, MaterialDTO, SiteDTO, VehicleType } from '@tz/shared';
import type { Feature, FeatureCollection, Geometry, LineString, Point } from 'geojson';
import { LngLatBounds, Map as MapLibreMap, Marker, type GeoJSONSource, type PaddingOptions } from 'maplibre-gl';
import { fitPitched } from '@/features/map/engine/camera';
import { createIcon } from '@/features/map/engine/icons';
import { SOURCE } from '@/features/map/engine/layers';
import type { BaseLayer, MapTheme } from '@/features/map/engine/palette';
import { ensurePmtilesProtocol } from '@/features/map/engine/protocol';
import { buildLaneLabels, buildSiteCollection } from '@/features/map/engine/siteData';
import { buildStyle, type OverlayToggles, type StyleData } from '@/features/map/engine/style';
import { buildTwinGround, buildVolumes } from '@/features/map/engine/twin';
import { cabVariant, VEHICLE_KIND } from '@/features/map/engine/vehicles';
import { bearingDeg, distanceM, lerpLonLat, type LonLat } from '@/features/map/geo/geodesy';
import { framePoints, type TripScene } from '../../model/tripScene';
import { driverLayers, DRIVER_SOURCE, FIRST_TRUCK_LAYER } from './driverLayers';
import { createPinElement, createTargetElement, setPinLabel, type TargetLook } from './markers';

/** Подписи меток (текст — из словаря, на языке водителя). */
export interface MapLabels {
  /** Пин завода на обзоре: «Цементный завод». */
  readonly plant: string;
  /** Откуда рейс: «Карьер «Северный»»; null — не подписывать. */
  readonly origin: string | null;
  /** Метка цели: «Место 14», «Весовая №1»; null — без подписи. */
  readonly target: string | null;
}

export interface DriverMapOptions {
  readonly container: HTMLElement;
  readonly site: SiteDTO;
  readonly materials: readonly MaterialDTO[];
  readonly theme: MapTheme;
  readonly lang: Lang;
  readonly base: BaseLayer;
  readonly plate: string | null;
  readonly vehicleType: VehicleType | null;
  /** Телефон: камера с меньшим наклоном, без лишней нагрузки. */
  readonly lite: boolean;
  /** Водитель сдвинул карту — камера больше не следует сама (кнопка «Моё место» вернёт). */
  readonly onFollowChange: (following: boolean) => void;
  /** WebGL потерян (true) или восстановлен (false): пока потерян — поверх простая схема. */
  readonly onContextLost: (lost: boolean) => void;
}

const EMPTY: FeatureCollection = { type: 'FeatureCollection', features: [] };

/** Слои движка, которые нужны водителю: без маршрутов всех поставщиков и зоны прибытия. */
const OVERLAYS: OverlayToggles = { routes: false, trucks: true, geofence: false, buildings3d: true, labels: true };

/** Наклон камеры над заводом: на телефоне меньше — меньше объёмов в кадре, легче видеокарте. */
const SITE_PITCH = { lite: 45, full: 55 } as const;
const SITE_MAX_ZOOM = 18.4;
const ROAD_MAX_ZOOM = 14.5;
/** Поля кадра, px. */
const FRAME_MARGIN = 56;
/** Кадр уже меньше этого (м) — расширяем, иначе камера упрётся в предельный масштаб на одной точке. */
const MIN_FRAME_M = 100;
/** Сколько карты оставить видимой при любом положении шторки, px. */
const MIN_FREE_PX = 120;
/** Как часто камера «догоняет» машину в пути, мс. */
const FOLLOW_EVERY_MS = 4_000;
/** Сколько машина едет от старой точки к новой, мс. */
const TWEEN_MS = 1_200;
/** Справа над картой — столбик круглых кнопок (48 px и поля): подпись пина туда не заходит, px. */
const LABEL_EDGE_PX = 68;
/** Пин завода нужен на обзоре; ближе — завод виден сам. */
const PLANT_PIN_MAX_ZOOM = 14.2;

type Mutable<T> = { -readonly [K in keyof T]: T[K] };

export class DriverMapController {
  readonly map: MapLibreMap;
  private readonly data: Mutable<StyleData>;
  private readonly plantPin: Marker;
  private originPin: Marker | null = null;
  private targetPin: Marker | null = null;
  private targetKey = '';
  private scene: TripScene | null = null;
  private labels: MapLabels = { plant: '', origin: null, target: null };
  private insets: Required<PaddingOptions> = { top: 0, right: 0, bottom: 0, left: 0 };
  private following = true;
  private lastFollowAt = 0;
  private styleReady = false;
  private destroyed = false;
  /** Вкладка «Рейс» на экране: скрытая карта камеру не двигает (кадр — при возвращении). */
  private active = true;
  private raf: number | null = null;
  /** Анимация машины: откуда и куда, когда начали. */
  private tween: { from: LonLat; to: LonLat; fromHeading: number; toHeading: number; start: number } | null = null;
  private truckAt: LonLat | null = null;
  private truckHeading = 0;
  private theme: MapTheme;
  private base: BaseLayer;
  private lang: Lang;
  private plate: string | null;
  private vehicleType: VehicleType | null;
  /** Камера двигается программно — dragstart от неё не считаем жестом водителя. */
  private programmatic = false;

  constructor(private readonly options: DriverMapOptions) {
    ensurePmtilesProtocol();
    const { site, materials } = options;
    this.theme = options.theme;
    this.base = options.base;
    this.lang = options.lang;
    this.plate = options.plate;
    this.vehicleType = options.vehicleType;
    const colors = new Map(materials.map((m) => [m.id, m.color]));
    const volumes = buildVolumes(site, (id) => colors.get(id));
    this.data = {
      site: buildSiteCollection(site, this.lang, materials),
      siteLabels: buildLaneLabels(site, this.lang),
      siteLive: EMPTY,
      siteTwin: buildTwinGround(site, volumes),
      site3d: volumes,
      routes: EMPTY,
      origins: EMPTY,
      trucks: EMPTY,
    };

    this.map = new MapLibreMap({
      container: options.container,
      style: this.style(),
      center: site.center,
      zoom: 15,
      pitch: 0,
      attributionControl: false,
      // Плотность пикселей не выше 2: на телефонах с ×3 карта иначе рисует в 2,25 раза больше точек.
      pixelRatio: Math.min(2, window.devicePixelRatio || 1),
      canvasContextAttributes: { antialias: false },
      fadeDuration: 0,
      maxTileCacheSize: 80,
      refreshExpiredTiles: false,
      minZoom: 4,
      maxZoom: 19.4,
      maxPitch: 60,
      // Водитель не должен случайно наклонить или развернуть карту двумя пальцами.
      dragRotate: false,
      pitchWithRotate: false,
      touchPitch: false,
    });
    this.map.touchZoomRotate.disableRotation();
    this.map.on('styleimagemissing', (e) => this.addIcon(e.id));
    this.map.on('style.load', () => {
      this.styleReady = true;
      this.addDriverLayers();
      this.pushScene();
    });
    // Жест водителя (перетащил, приблизил пальцами) — перестаём следовать, пока он не нажмёт «Моё место».
    this.map.on('dragstart', () => this.userMoved());
    this.map.on('zoomstart', (e) => {
      if ((e as { originalEvent?: unknown }).originalEvent) this.userMoved();
    });
    this.map.on('zoom', () => this.updatePinVisibility());
    // Потеря WebGL бывает временной (фон, нехватка памяти): MapLibre восстанавливает отрисовку сам,
    // а мы на это время показываем схему поверх — контейнер карты не трогаем.
    this.map.on('webglcontextlost', () => {
      if (!this.destroyed) options.onContextLost(true);
    });
    this.map.on('webglcontextrestored', () => {
      if (this.destroyed) return;
      options.onContextLost(false);
      this.map.resize();
      if (this.following) this.frame(0);
    });
    // Плитки без интернета не грузятся — это не ошибка карты; пишем в консоль и живём дальше.
    this.map.on('error', (e) => console.warn('[driver-map]', e.error?.message ?? e));

    // Значок пина — ровно на точке (якорь «центр»), подпись — сбоку (trip.css), у края экрана — с другой стороны.
    this.plantPin = new Marker({ element: createPinElement('plant', ''), anchor: 'center' }).setLngLat(site.gate).addTo(this.map);
    this.map.on('moveend', () => {
      this.updatePinVisibility();
      this.placePinLabels();
    });
  }

  destroy(): void {
    this.destroyed = true;
    if (this.raf !== null) cancelAnimationFrame(this.raf);
    this.plantPin.remove();
    this.originPin?.remove();
    this.targetPin?.remove();
    this.map.remove();
  }

  // ───────────────────────────── Вход ─────────────────────────────

  /** Вкладка «Рейс» снова на экране: размер мог измениться, камера — к этапу (если водитель её не двигал). */
  setActive(active: boolean): void {
    if (active === this.active) return;
    this.active = active;
    if (!active || this.destroyed) return;
    this.map.resize();
    if (this.following) this.frame(0);
  }

  setAppearance(theme: MapTheme, base: BaseLayer, lang: Lang): void {
    if (theme === this.theme && base === this.base && lang === this.lang) return;
    if (lang !== this.lang) {
      this.data.site = buildSiteCollection(this.options.site, lang, this.options.materials);
      this.data.siteLabels = buildLaneLabels(this.options.site, lang);
    }
    this.theme = theme;
    this.base = base;
    this.lang = lang;
    this.styleReady = false;
    this.map.setStyle(this.style(), { diff: false });
  }

  setVehicle(plate: string | null, vehicleType: VehicleType | null): void {
    if (plate === this.plate && vehicleType === this.vehicleType) return;
    this.plate = plate;
    this.vehicleType = vehicleType;
    this.renderTruck();
  }

  setLabels(labels: MapLabels): void {
    const changed = labels.plant !== this.labels.plant || labels.origin !== this.labels.origin || labels.target !== this.labels.target;
    this.labels = labels;
    if (!changed) return;
    setPinLabel(this.plantPin.getElement(), labels.plant);
    if (this.originPin) setPinLabel(this.originPin.getElement(), labels.origin ?? '');
    this.targetKey = '';
    this.syncMarkers();
  }

  /** Края карты, закрытые шторкой и плашкой статуса: камера целится в видимую часть. */
  setInsets(insets: Required<PaddingOptions>): void {
    const prev = this.insets;
    if (prev.top === insets.top && prev.bottom === insets.bottom && prev.left === insets.left && prev.right === insets.right) return;
    this.insets = insets;
    if (this.following) this.frame(350);
  }

  setScene(scene: TripScene): void {
    const prev = this.scene;
    this.scene = scene;
    if (prev?.cameraKey !== scene.cameraKey) {
      this.setFollowing(true);
      this.moveTruck(scene, false);
      this.pushScene();
      this.frame(prev === null ? 0 : 900);
      return;
    }
    this.moveTruck(scene, true);
    this.pushScene();
    // В пути камера догоняет машину не чаще раза в 4 с — карта не «плывёт» под пальцем.
    const now = performance.now();
    if (this.following && scene.camera === 'truck' && now - this.lastFollowAt > FOLLOW_EVERY_MS) this.frame(900);
  }

  /** «Моё место»: вернуть камеру к машине (или к кадру этапа) и снова следовать. */
  recenter(): void {
    this.setFollowing(true);
    this.frame(700);
  }

  // ───────────────────────────── Камера ─────────────────────────────

  private userMoved(): void {
    if (this.programmatic) return;
    this.setFollowing(false);
  }

  private setFollowing(value: boolean): void {
    if (this.following === value) return;
    this.following = value;
    this.options.onFollowChange(value);
  }

  private frame(duration: number): void {
    const scene = this.scene;
    if (!scene || this.destroyed || !this.active) return;
    this.lastFollowAt = performance.now();
    const padding = this.fitPadding();
    this.programmatic = true;
    this.map.once('moveend', () => {
      this.programmatic = false;
    });
    const points = this.withTruck(framePoints(scene));
    if (scene.camera === 'site' || scene.camera === 'plant') {
      this.framePlant(scene.camera === 'plant' ? this.plantPoints() : this.expand(points), duration);
      return;
    }
    if (points.length === 0) {
      this.framePlant(this.plantPoints(), duration);
      return;
    }
    // Не fitBounds: он прибавляет к полям ещё и поля камеры, оставшиеся от кадра над заводом (easeTo с padding),
    // и при поднятой шторке «не может вписать» — камера тогда не двигается вовсе (рейс завершён → весь маршрут).
    // Подбор на копии камеры с явными полями, и те же поля — в easeTo.
    const bounds = new LngLatBounds();
    for (const p of points) bounds.extend(p);
    const fit = fitPitched(this.map, points, { center: bounds.getCenter().toArray(), zoom: this.map.getZoom() }, {
      bearing: 0,
      pitch: 0,
      margin: 0,
      insets: padding,
      maxZoom: scene.camera === 'truck' ? ROAD_MAX_ZOOM : 15,
      headroom: 0,
    });
    this.map.easeTo({ ...fit, padding, duration, essential: true });
  }

  /** Анимированная машина — в кадр по её текущему месту. */
  private withTruck(points: LonLat[]): LonLat[] {
    const scene = this.scene;
    if (!scene?.truck || scene.camera === 'route') return points;
    return [scene.truck.at, ...points];
  }

  /** Кадр над заводом: наклон, поворот вдоль подъездной дороги (снизу вверх — к воротам). */
  private framePlant(points: readonly LonLat[], duration: number): void {
    if (points.length === 0) return;
    const pitch = this.options.lite ? SITE_PITCH.lite : SITE_PITCH.full;
    const bearing = Math.round(bearingDeg(this.options.site.junction, this.options.site.gate));
    const center = lerpLonLat(points[0]!, points[points.length - 1]!, 0.5);
    const fit = fitPitched(this.map, points, { center, zoom: 16.5 }, {
      bearing,
      pitch,
      margin: FRAME_MARGIN,
      insets: this.insets,
      maxZoom: SITE_MAX_ZOOM,
      headroom: 0.04,
    });
    this.map.easeTo({ ...fit, padding: this.insets, duration, essential: true });
  }

  /** Слишком маленький кадр (машина и цель рядом) — добавить окрестность, чтобы было видно, где это. */
  private expand(points: readonly LonLat[]): LonLat[] {
    if (points.length === 0) return this.plantPoints();
    let span = 0;
    for (const p of points) span = Math.max(span, distanceM(points[0]!, p));
    if (span >= MIN_FRAME_M) return [...points];
    const [lon, lat] = points[0]!;
    const dLat = MIN_FRAME_M / 2 / 111_320;
    const dLon = dLat / Math.cos((lat * Math.PI) / 180);
    return [...points, [lon - dLon, lat - dLat], [lon + dLon, lat + dLat]];
  }

  private plantPoints(): LonLat[] {
    return this.options.site.features
      .filter((f) => f.properties.kind !== 'geofence' && f.properties.kind !== 'access_road' && f.properties.kind !== 'rail')
      .flatMap((f): LonLat[] => {
        const g = f.geometry;
        if (g.type === 'Point') return [g.coordinates];
        if (g.type === 'LineString') return g.coordinates;
        return g.coordinates.flat();
      });
  }

  private padded(px: number): Required<PaddingOptions> {
    const i = this.insets;
    return { top: i.top + px, right: i.right + px, bottom: i.bottom + px, left: i.left + px };
  }

  /**
   * Поля кадра с запасом, но так, чтобы для маршрута осталось место: шторка поднята высоко —
   * нижнее поле уменьшаем (иначе MapLibre «не может вписать» и камера не двигается вовсе).
   */
  private fitPadding(): Required<PaddingOptions> {
    const padding = this.padded(FRAME_MARGIN);
    const { clientWidth: width, clientHeight: height } = this.map.getContainer();
    const lackY = MIN_FREE_PX - (height - padding.top - padding.bottom);
    if (lackY > 0) padding.bottom = Math.max(0, padding.bottom - lackY);
    const lackX = MIN_FREE_PX - (width - padding.left - padding.right);
    if (lackX > 0) padding.right = Math.max(0, padding.right - lackX);
    return padding;
  }

  // ───────────────────────────── Своя машина ─────────────────────────────

  private moveTruck(scene: TripScene, animate: boolean): void {
    const next = scene.truck;
    if (!next) {
      this.tween = null;
      this.truckAt = null;
      this.renderTruck();
      return;
    }
    const from = this.truckAt;
    if (!animate || !from || distanceM(from, next.at) < 0.5 || distanceM(from, next.at) > 5_000) {
      this.tween = null;
      this.truckAt = next.at;
      this.truckHeading = next.heading;
      this.renderTruck();
      return;
    }
    this.tween = { from, to: next.at, fromHeading: this.truckHeading, toHeading: next.heading, start: performance.now() };
    this.kick();
  }

  private kick(): void {
    if (this.raf === null && !this.destroyed) this.raf = requestAnimationFrame(this.loop);
  }

  private readonly loop = (): void => {
    this.raf = null;
    const tween = this.tween;
    if (!tween) return;
    const t = Math.min(1, (performance.now() - tween.start) / TWEEN_MS);
    const ease = 1 - (1 - t) ** 3;
    this.truckAt = lerpLonLat(tween.from, tween.to, ease);
    const turn = ((((tween.toHeading - tween.fromHeading) % 360) + 540) % 360) - 180;
    this.truckHeading = tween.fromHeading + turn * ease;
    this.renderTruck();
    if (t < 1) this.kick();
    else this.tween = null;
  };

  private renderTruck(): void {
    const scene = this.scene;
    const at = this.truckAt;
    const features: Feature<Point>[] = [];
    if (scene?.truck && at) {
      features.push({
        type: 'Feature',
        geometry: { type: 'Point', coordinates: [at[0], at[1]] },
        properties: {
          id: 'me',
          tone: 'process',
          plate: this.plate ?? '',
          rank: 3,
          kind: this.vehicleType ? (VEHICLE_KIND[this.vehicleType] ?? 'tipper') : 'tipper',
          variant: cabVariant(this.plate ?? ''),
          heading: this.truckHeading,
          estimated: scene.truck.estimated,
        },
      });
    }
    this.data.trucks = { type: 'FeatureCollection', features };
    this.setSource(SOURCE.trucks, this.data.trucks);
    this.setSource(DRIVER_SOURCE.me, { type: 'FeatureCollection', features });
  }

  // ───────────────────────────── Слои рейса ─────────────────────────────

  private style() {
    return buildStyle({
      origin: window.location.origin,
      theme: this.theme,
      labelLang: this.lang === 'en' ? 'en' : 'ru',
      base: this.base,
      overlays: OVERLAYS,
      lat: this.options.site.center[1],
      data: this.data,
    });
  }

  private addDriverLayers(): void {
    for (const id of Object.values(DRIVER_SOURCE)) {
      if (!this.map.getSource(id)) this.map.addSource(id, { type: 'geojson', data: EMPTY });
    }
    const before = this.map.getLayer(FIRST_TRUCK_LAYER) ? FIRST_TRUCK_LAYER : undefined;
    for (const layer of driverLayers({ theme: this.theme, base: this.base, lat: this.options.site.center[1] })) {
      if (!this.map.getLayer(layer.id)) this.map.addLayer(layer, before);
    }
  }

  /** Сцена → источники слоёв и метки. */
  private pushScene(): void {
    const scene = this.scene;
    if (!scene) return;
    if (this.styleReady) {
      const line = (coords: readonly LonLat[] | null, role: string): Feature<LineString>[] =>
        coords && coords.length >= 2 ? [{ type: 'Feature', geometry: { type: 'LineString', coordinates: coords.map((p) => [p[0], p[1]]) }, properties: { role } }] : [];
      this.setSource(DRIVER_SOURCE.route, {
        type: 'FeatureCollection',
        features: [...line(scene.passed, 'passed'), ...line(scene.ahead, 'ahead')],
      });
      this.setSource(DRIVER_SOURCE.path, { type: 'FeatureCollection', features: line(scene.path, 'path') });
      this.setSource(DRIVER_SOURCE.target, this.featureCollection(scene.target?.featureId ?? null, 'target'));
      this.setSource(DRIVER_SOURCE.stall, this.featureCollection(scene.stall?.featureId ?? null, 'stall'));
      this.renderTruck();
    }
    this.syncMarkers();
  }

  private featureCollection(featureId: string | null, role: string): FeatureCollection {
    if (featureId === null) return EMPTY;
    const feature = this.options.site.features.find((f) => f.id === featureId);
    if (!feature) return EMPTY;
    return { type: 'FeatureCollection', features: [{ type: 'Feature', geometry: feature.geometry as Geometry, properties: { role } }] };
  }

  /** Метки поверх карты: откуда рейс и цель на заводе (с пульсом). */
  private syncMarkers(): void {
    const scene = this.scene;
    const origin = scene?.origin ?? null;
    if (origin && scene?.camera === 'route') {
      if (!this.originPin) this.originPin = new Marker({ element: createPinElement('origin', this.labels.origin ?? ''), anchor: 'center' });
      this.originPin.setLngLat(origin).addTo(this.map);
      this.placePinLabels();
    } else {
      this.originPin?.remove();
      this.originPin = null;
    }

    const target = scene?.target ?? null;
    const look: TargetLook | null = target ? (target.kind === 'stall' || target.kind === 'parking' ? 'pulse' : 'flag') : null;
    const key = target ? `${target.kind}:${target.at.join(',')}:${this.labels.target ?? ''}` : '';
    if (key === this.targetKey) return;
    this.targetKey = key;
    this.targetPin?.remove();
    this.targetPin = null;
    if (target && look) {
      // Своя машина уже на месте — пульс без точки в центре, чтобы её не закрыть.
      const truckOnTarget = Boolean(scene?.truck && distanceM(scene.truck.at, target.at) < 6);
      this.targetPin = new Marker({ element: createTargetElement(look, this.labels.target, !truckOnTarget), anchor: look === 'pulse' ? 'center' : 'bottom' })
        .setLngLat(target.at)
        .addTo(this.map);
    }
  }

  /** Подпись пина не должна уходить за правый край: тогда она слева от значка. */
  private placePinLabels(): void {
    const width = this.map.getContainer().clientWidth;
    for (const pin of [this.plantPin, this.originPin]) {
      if (!pin) continue;
      const element = pin.getElement();
      const label = element.querySelector<HTMLElement>('.drv-pin-label');
      if (!label) continue;
      const x = this.map.project(pin.getLngLat()).x;
      const reach = element.offsetWidth / 2 + 6 + label.offsetWidth;
      // Влево — только если справа тесно, а слева подпись помещается целиком.
      const flip = x + reach > width - LABEL_EDGE_PX && x - reach >= 8;
      element.classList.toggle('drv-pin-flip', flip);
    }
  }

  private updatePinVisibility(): void {
    this.plantPin.getElement().classList.toggle('drv-pin-hidden', this.map.getZoom() > PLANT_PIN_MAX_ZOOM);
  }

  private setSource(id: string, data: FeatureCollection): void {
    this.map.getSource<GeoJSONSource>(id)?.setData(data);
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
}
