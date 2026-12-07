/**
 * Карта рейса (React-обёртка): создаёт DriverMapController один раз — смена этапа рейса, живой GPS,
 * новая шторка и переход на другие вкладки карту не пересоздают, только передают ей сцену.
 * Нет WebGL или карта не создалась — простая схема (StaticTripMap) с той же шторкой поверх, без пустого
 * экрана. WebGL потерян на время — схема поверх живой карты, пока MapLibre не восстановит отрисовку.
 * Внизу слева — подпись источников карты (© OpenStreetMap, Esri на спутнике), над шторкой.
 */
import 'maplibre-gl/dist/maplibre-gl.css';
import type { MaterialDTO, SiteDTO, VehicleType } from '@tz/shared';
import { useEffect, useRef, useState } from 'react';
import { useLang } from '@/lib/i18n';
import { effectiveBase, useSatelliteBlock } from '@/features/map/useMapPreferences';
import type { TripScene } from '../../model/tripScene';
import { DriverMapController, type MapLabels } from './DriverMapController';
import { StaticTripMap } from './StaticTripMap';
import { useDocumentTheme } from './useDocumentTheme';

export interface DriverMapProps {
  readonly site: SiteDTO;
  readonly materials: readonly MaterialDTO[];
  readonly scene: TripScene;
  readonly labels: MapLabels;
  /** Закрыто сверху (плашка статуса) и снизу (шторка), px. */
  readonly insetTop: number;
  readonly insetBottom: number;
  readonly plate: string | null;
  readonly vehicleType: VehicleType | null;
  /** Меняется при нажатии «Моё место». */
  readonly recenterSignal: number;
  readonly onFollowChange: (following: boolean) => void;
  /** Вкладка «Рейс» на экране (карта живёт и на других вкладках, но скрыта). */
  readonly active: boolean;
  readonly className?: string;
}

/** Ширина столбика круглых кнопок над картой справа (48 px и поле), px. */
const RIGHT_BUTTONS_PX = 56;

/** Есть ли у браузера WebGL вообще (без него MapLibre не создаётся). */
function hasWebGl(): boolean {
  try {
    const canvas = document.createElement('canvas');
    return Boolean(canvas.getContext('webgl2') ?? canvas.getContext('webgl'));
  } catch {
    return false;
  }
}

/** Телефон или слабое устройство: камера с меньшим наклоном. */
function isLiteDevice(): boolean {
  return window.matchMedia('(max-width: 640px)').matches || (navigator.hardwareConcurrency ?? 8) <= 4;
}

export default function DriverMap(props: DriverMapProps) {
  const { site, materials, scene, labels, insetTop, insetBottom, plate, vehicleType, recenterSignal, onFollowChange, active, className } = props;
  const containerRef = useRef<HTMLDivElement>(null);
  const [controller, setController] = useState<DriverMapController | null>(null);
  const [failed, setFailed] = useState(false);
  const [lost, setLost] = useState(false);
  const { lang } = useLang();
  const theme = useDocumentTheme();
  const base = effectiveBase(null, useSatelliteBlock());

  // Начальные значения — через ref: карта создаётся один раз на площадку, а не на каждую смену темы.
  const initial = useRef({ theme, base, lang, materials, plate, vehicleType, onFollowChange });
  initial.current = { theme, base, lang, materials, plate, vehicleType, onFollowChange };

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    if (!hasWebGl()) {
      setFailed(true);
      return;
    }
    const init = initial.current;
    let instance: DriverMapController;
    try {
      instance = new DriverMapController({
        container,
        site,
        materials: init.materials,
        theme: init.theme,
        lang: init.lang,
        base: init.base,
        plate: init.plate,
        vehicleType: init.vehicleType,
        lite: isLiteDevice(),
        onFollowChange: (following) => initial.current.onFollowChange(following),
        onContextLost: setLost,
      });
    } catch (error) {
      console.warn('[driver-map] карта не создалась — показываем схему', error);
      setFailed(true);
      return;
    }
    setController(instance);
    if (import.meta.env.DEV) (window as Window & { __tzDriverMap?: DriverMapController }).__tzDriverMap = instance;
    return () => {
      setController(null);
      setLost(false);
      instance.destroy();
    };
  }, [site]);

  useEffect(() => {
    controller?.setActive(active);
  }, [controller, active]);

  useEffect(() => {
    controller?.setAppearance(theme, base, lang);
  }, [controller, theme, base, lang]);

  useEffect(() => {
    controller?.setVehicle(plate, vehicleType);
  }, [controller, plate, vehicleType]);

  useEffect(() => {
    controller?.setLabels(labels);
  }, [controller, labels]);

  useEffect(() => {
    // Справа сверху — столбик круглых кнопок: цель камеры не прячется под ними.
    controller?.setInsets({ top: insetTop, bottom: insetBottom, left: 0, right: RIGHT_BUTTONS_PX });
  }, [controller, insetTop, insetBottom]);

  useEffect(() => {
    controller?.setScene(scene);
  }, [controller, scene]);

  useEffect(() => {
    if (recenterSignal > 0) controller?.recenter();
  }, [controller, recenterSignal]);

  if (failed) return <StaticTripMap scene={scene} gate={site.gate} className={className} />;
  return (
    <div className={className}>
      {/* MapLibre сам ставит контейнеру position: relative — размер задаём через size-full. */}
      <div ref={containerRef} className="drv-map size-full" />
      {lost && <StaticTripMap scene={scene} gate={site.gate} className="absolute inset-0" />}
      <MapAttribution satellite={base === 'satellite' && !lost} bottom={insetBottom} />
    </div>
  );
}

/** Подпись источников карты — мелко внизу слева, над шторкой (её край — insetBottom). */
function MapAttribution({ satellite, bottom }: { satellite: boolean; bottom: number }) {
  return (
    <p
      className="drv-attribution pointer-events-none absolute left-2 z-[1] rounded px-1 text-[10px] leading-4"
      style={{ bottom: bottom + 4 }}
    >
      © OpenStreetMap{satellite ? ' · Esri' : ''}
    </p>
  );
}
