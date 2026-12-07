/**
 * Карта диспетчера — главная часть экрана: завод и подъезды на ГИС-подложке, машины вживую.
 * Карта плоская (без наклона 3D) и без кнопок слоёв — диспетчеру они не нужны в работе.
 * Поверх карты: поиск по номеру, «К заводу» / «Все подъезды», легенда, карточка выбранной машины
 * и всплывающие карточки объектов.
 *
 * Три варианта кнопок: широкая карта — с подписями; узкая (ноутбук с открытой панелью) — значки;
 * сенсорный экран (touch) — кнопки 44 px, поиск во всю ширину, карточка машины — в нижнем листе, а не на карте.
 */
import { FINAL_STATUSES } from '@tz/shared';
import { Factory, Route } from 'lucide-react';
import { useCallback, useLayoutEffect, useMemo, useRef, useState, type RefObject } from 'react';
import {
  DEFAULT_OVERLAYS,
  effectiveBase,
  GisMap,
  MapLegend,
  MapPopup,
  MapSearch,
  useMapPreferences,
  useSatelliteBlock,
  type LayersVariant,
  type MapController,
  type MapEvents,
  type MapInsets,
  type SearchItem,
} from '@/features/map';
import { useBootstrap } from '@/lib/bootstrap';
import { useT } from '@/lib/i18n';
import { Button, cn, IconButton } from '@/ui';
import { useDispatcherData } from '../data/snapshot';
import type { MapFocusState } from './mapFocus';
import { ObjectPopup, RoutePopup } from './ObjectPopup';
import { TruckCard } from './TruckCard';
import { useTruckInput } from './useMapData';

/** Уже этой ширины карта — кнопки только значками, чтобы левая и правая группы не наезжали друг на друга. */
const DENSE_WIDTH_PX = 1100;
/** Карточка машины слева (22rem + поля): камера «показать / следить» целится правее неё, а не под неё. */
const CARD_INSET_PX = 372;

function useSearchItems(controller: MapController | null): SearchItem[] {
  const t = useT();
  const { materialName } = useBootstrap();
  const { snapshot } = useDispatcherData();
  return useMemo(
    () =>
      snapshot.visits
        .filter((v) => !FINAL_STATUSES.includes(v.status))
        .map((v) => ({
          id: v.id,
          plate: v.plate,
          hint: `${t(`common.visitStatus.${v.status}`)} · ${materialName(v.materialId)}`,
          onMap: controller?.isOnMap(v.id) ?? false,
        })),
    [snapshot.visits, t, materialName, controller],
  );
}

function useWidth(): [RefObject<HTMLDivElement | null>, number] {
  const ref = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  useLayoutEffect(() => {
    const element = ref.current;
    if (!element) return;
    const update = () => setWidth(element.clientWidth);
    update();
    const observer = new ResizeObserver(update);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  return [ref, width];
}

export interface DispatcherMapProps {
  readonly focus: MapFocusState;
  /** Телефон или планшет: крупные кнопки, карточка машины — снаружи (в нижнем листе). */
  readonly touch?: boolean;
  /** Края, закрытые панелями (нижний лист), px. */
  readonly insets?: MapInsets;
  /** Контроллер карты готов — для карточки машины вне карты. */
  readonly onController?: (controller: MapController | null) => void;
}

export function DispatcherMap({ focus, touch = false, insets, onController }: DispatcherMapProps) {
  const t = useT();
  const { data, routes, suppliers, materials } = useBootstrap();
  const trucks = useTruckInput();
  const { prefs } = useMapPreferences();
  const satelliteBlock = useSatelliteBlock();
  const base = effectiveBase(prefs.base, satelliteBlock);
  // Диспетчеру — простая плоская карта сверху: без наклона 3D и без кнопок слоёв.
  const overlays = useMemo(() => ({ ...DEFAULT_OVERLAYS, buildings3d: false }), []);
  const [controller, setController] = useState<MapController | null>(null);
  const { selection, setSelection, followId, setFollowId, onReady: focusReady, api } = focus;
  const searchItems = useSearchItems(controller);
  const [wrapRef, width] = useWidth();
  const variant: LayersVariant = touch ? 'touch' : width > 0 && width < DENSE_WIDTH_PX ? 'dense' : 'full';

  const onReady = useCallback(
    (instance: MapController | null) => {
      focusReady(instance);
      setController(instance);
      onController?.(instance);
    },
    [focusReady, onController],
  );

  const events = useMemo(
    (): MapEvents => ({
      onTruckClick: (visitId) => setSelection({ kind: 'truck', visitId }),
      onObjectClick: (target, at) => setSelection({ kind: 'object', target, at }),
      onRouteClick: (routeId, at) => setSelection({ kind: 'route', routeId, at }),
      onBackgroundClick: () => setSelection({ kind: 'none' }),
      onFollowEnd: () => setFollowId(null),
    }),
    [setSelection, setFollowId],
  );

  const closeSelection = useCallback(() => {
    setSelection({ kind: 'none' });
    setFollowId(null);
  }, [setSelection, setFollowId]);

  const selectedTruck = selection.kind === 'truck' ? selection.visitId : null;
  const cardOpen = !touch && selectedTruck !== null && controller !== null;
  const mapInsets = useMemo(
    (): MapInsets | undefined => (cardOpen ? { ...insets, left: Math.min(CARD_INSET_PX, Math.round(width * 0.5)) } : insets),
    [cardOpen, insets, width],
  );
  const toPlant = () => controller?.flyToPlant();
  const toRegion = () => controller?.flyToRegion();

  return (
    <div ref={wrapRef} className="absolute inset-0">
      <GisMap
        site={data.site}
        routes={routes}
        suppliers={suppliers}
        materials={materials}
        trucks={trucks}
        base={base}
        overlays={overlays}
        selectedTruckId={selectedTruck}
        selectedRouteId={selection.kind === 'route' ? selection.routeId : null}
        followTruckId={followId}
        events={events}
        onReady={onReady}
        insets={mapInsets}
        compact={touch}
        className="absolute inset-0"
      >
        {touch ? (
          <div className="pointer-events-none absolute left-2.5 right-16 top-2.5 z-20 flex items-center gap-2">
            <MapSearch items={searchItems} onPick={api.showVisit} className="pointer-events-auto min-w-0 flex-1" touch />
            <IconButton size="md" variant="secondary" icon={<Factory aria-hidden="true" />} label={t('map.toPlant')} onClick={toPlant} className="pointer-events-auto shadow-card" />
            <IconButton size="md" variant="secondary" icon={<Route aria-hidden="true" />} label={t('map.allRoutes')} onClick={toRegion} className="pointer-events-auto shadow-card" />
          </div>
        ) : (
          <div className="pointer-events-none absolute inset-y-3 left-3 z-20 flex flex-col items-start gap-2">
            <div className="pointer-events-auto flex flex-wrap items-center gap-2">
              <MapSearch items={searchItems} onPick={api.showVisit} className={variant === 'dense' ? 'w-52' : undefined} />
              {variant === 'dense' ? (
                <>
                  <IconButton size="sm" variant="secondary" icon={<Factory aria-hidden="true" />} label={t('map.toPlant')} onClick={toPlant} className="size-10 shadow-card" />
                  <IconButton size="sm" variant="secondary" icon={<Route aria-hidden="true" />} label={t('map.allRoutes')} onClick={toRegion} className="size-10 shadow-card" />
                </>
              ) : (
                <>
                  <Button size="sm" variant="secondary" icon={<Factory aria-hidden="true" />} title={t('map.toPlantHint')} onClick={toPlant} className="h-10 shadow-card">
                    {t('map.toPlant')}
                  </Button>
                  <Button size="sm" variant="secondary" icon={<Route aria-hidden="true" />} title={t('map.allRoutesHint')} onClick={toRegion} className="h-10 shadow-card">
                    {t('map.allRoutes')}
                  </Button>
                </>
              )}
            </div>
            {selectedTruck && controller && (
              <div className="flex min-h-0 flex-1 flex-col pb-9">
                <TruckCard
                  key={selectedTruck}
                  visitId={selectedTruck}
                  controller={controller}
                  following={followId === selectedTruck}
                  onFollow={(follow) => setFollowId(follow ? selectedTruck : null)}
                  onClose={closeSelection}
                />
              </div>
            )}
          </div>
        )}
        {touch && (
          <div className="absolute right-2.5 top-[10.5rem] z-20 flex flex-col items-end gap-2">
            <MapLegend compact />
          </div>
        )}
        {!touch && (
          <div className="absolute bottom-7 right-2.5 z-20 flex flex-col items-end">
            <MapLegend />
          </div>
        )}
        {controller && selection.kind === 'object' && (
          <MapPopup key={selection.target.featureId} controller={controller} at={selection.at} onClose={closeSelection}>
            <ObjectPopup target={selection.target} />
          </MapPopup>
        )}
        {controller && selection.kind === 'route' && (
          <MapPopup key={selection.routeId} controller={controller} at={selection.at} onClose={closeSelection}>
            <RoutePopup routeId={selection.routeId} />
          </MapPopup>
        )}
      </GisMap>
    </div>
  );
}
