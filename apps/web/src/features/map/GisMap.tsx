/**
 * ГИС-карта завода и подъездов (MapLibre GL + локальная подложка OpenStreetMap).
 * Компонент создаёт MapController один раз и передаёт ему данные в эффектах — сам почти не
 * перерисовывается. Элементы управления (поиск, слои, легенда) — дети, поверх карты.
 */
import 'maplibre-gl/dist/maplibre-gl.css';
import './map.css';
import type { MaterialDTO, RouteDTO, SiteDTO, SupplierDTO } from '@tz/shared';
import { useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { useLang, useT } from '@/lib/i18n';
import { getPlantNow } from '@/lib/store';
import { useTheme } from '@/lib/theme';
import { cn } from '@/ui';
import { MapController, type MapEvents, type MapInsets, type TruckInput } from './engine/MapController';
import type { BaseLayer, OverlayToggles } from './engine/style';
import { MapFooter } from './ui/MapFooter';
import { useMapLocale, useMapTexts } from './useMapTexts';

export interface GisMapProps {
  readonly site: SiteDTO;
  readonly routes: readonly RouteDTO[];
  readonly suppliers: readonly SupplierDTO[];
  readonly materials: readonly MaterialDTO[];
  readonly trucks: TruckInput | null;
  readonly base: BaseLayer;
  readonly overlays: OverlayToggles;
  readonly selectedTruckId?: string | null;
  readonly selectedRouteId?: string | null;
  readonly followTruckId?: string | null;
  readonly events: MapEvents;
  /** Контроллер готов (или уничтожен — null): для кнопок «К заводу», поиска, всплывающих карточек. */
  readonly onReady?: (controller: MapController | null) => void;
  /** Края карты, закрытые панелями (нижний лист на телефоне), px: камера целится в видимую часть. */
  readonly insets?: MapInsets;
  /** Сенсорный экран: кнопки масштаба и компаса 44 px, без координат под курсором. */
  readonly compact?: boolean;
  /** Положение задаёт вызывающий (absolute inset-0 / relative h-…); по умолчанию — relative. */
  readonly className?: string;
  readonly children?: ReactNode;
}

export function GisMap({
  site,
  routes,
  suppliers,
  materials,
  trucks,
  base,
  overlays,
  selectedTruckId = null,
  selectedRouteId = null,
  followTruckId = null,
  events,
  onReady,
  insets,
  compact = false,
  className,
  children,
}: GisMapProps) {
  const t = useT();
  const { lang } = useLang();
  const { resolved: theme } = useTheme();
  const containerRef = useRef<HTMLDivElement>(null);
  const [controller, setController] = useState<MapController | null>(null);
  const texts = useMapTexts(site.name[lang] || site.name.ru);
  const locale = useMapLocale();
  const pointerRef = useRef<(at: readonly [number, number] | null) => void>(() => undefined);

  // Начальные значения читаем через ref: карта создаётся один раз на площадку, а не на каждую смену темы.
  const initial = useRef({ theme, lang, base, overlays, texts, locale, events, site, routes, suppliers, materials });
  initial.current = { theme, lang, base, overlays, texts, locale, events, site, routes, suppliers, materials };
  // Справочники приходят заново при каждом обновлении настроек (смена режима ИИ и т. п.) — новые объекты
  // с тем же содержимым. Пересоздаём карту, только если поменялся сам генплан или маршруты.
  const geometryKey = useMemo(
    () =>
      JSON.stringify([
        site,
        routes,
        suppliers.map((x) => [x.id, x.name, x.kind, x.routeId]),
        materials.map((x) => [x.id, x.color, x.pointId]),
      ]),
    [site, routes, suppliers, materials],
  );

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    const init = initial.current;
    const instance = new MapController({
      container,
      site: init.site,
      routes: init.routes,
      suppliers: init.suppliers,
      materials: init.materials,
      theme: init.theme,
      lang: init.lang,
      base: init.base,
      overlays: init.overlays,
      locale: init.locale,
      texts: init.texts,
      plantNow: getPlantNow,
      events: { ...init.events, onPointer: (at) => pointerRef.current(at) },
    });
    setController(instance);
    // Для отладки в консоли браузера (только в разработке): window.__tzMap.map, .positionOf(id)…
    if (import.meta.env.DEV) (window as Window & { __tzMap?: MapController }).__tzMap = instance;
    return () => {
      setController(null);
      instance.destroy();
    };
  }, [geometryKey]);

  useEffect(() => {
    onReady?.(controller);
  }, [controller, onReady]);

  useEffect(() => {
    controller?.setEvents({ ...events, onPointer: (at) => pointerRef.current(at) });
  }, [controller, events]);

  useEffect(() => {
    controller?.setAppearance(theme, lang, base);
  }, [controller, theme, lang, base]);

  useEffect(() => {
    controller?.setOverlays(overlays);
  }, [controller, overlays]);

  useEffect(() => {
    controller?.setTexts(texts);
  }, [controller, texts]);

  useEffect(() => {
    if (trucks) controller?.updateTrucks(trucks);
  }, [controller, trucks]);

  useEffect(() => {
    controller?.selectTruck(selectedTruckId);
  }, [controller, selectedTruckId]);

  useEffect(() => {
    controller?.selectRoute(selectedRouteId);
  }, [controller, selectedRouteId]);

  useEffect(() => {
    controller?.follow(followTruckId);
  }, [controller, followTruckId]);

  const insetTop = insets?.top ?? 0;
  const insetRight = insets?.right ?? 0;
  const insetBottom = insets?.bottom ?? 0;
  const insetLeft = insets?.left ?? 0;
  useEffect(() => {
    controller?.setInsets({ top: insetTop, right: insetRight, bottom: insetBottom, left: insetLeft });
  }, [controller, insetTop, insetRight, insetBottom, insetLeft]);

  return (
    <div
      className={cn('tz-map isolate overflow-hidden bg-surface-2', compact && 'tz-map-compact', className ?? 'relative')}
      // Нижний лист закрывает низ карты: масштабная линейка и подписи источников поднимаются над ним.
      style={{ '--tz-map-inset-bottom': `${insetBottom}px` } as CSSProperties}
      role="region"
      aria-label={t('map.aria')}
    >
      {/* MapLibre сам ставит контейнеру position: relative — поэтому размер задаём через h-full / w-full. */}
      <div ref={containerRef} className="h-full w-full" />
      {controller && children}
      <MapFooter base={base} pointerRef={pointerRef} compact={compact} />
    </div>
  );
}
