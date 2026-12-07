/**
 * Вкладка «Рейс»: карта на весь экран (от верха до меню разделов), сверху — плашка статуса и круглые
 * кнопки, снизу — шторка этапа. Карта живёт здесь и не пересоздаётся при смене этапа: этапы
 * (шторка и плашка) — дети, а карта получает только новую сцену.
 *
 * Высота меню разделов — CSS-переменная --driver-tabbar-h (её ставит оболочка); пока её нет —
 * 56 px + safe-area, как у нижнего меню.
 *
 * Вкладка живёт всё время работы приложения (оболочка рисует её вне маршрутов): на других вкладках
 * она скрыта (active = false) — WebGL, плитки, камера и положение шторки сохраняются, при возвращении
 * карта уже на месте, без белого экрана.
 */
import './trip.css';
import type { VehicleType } from '@tz/shared';
import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from 'react';
import { cn } from '@/ui';
import type { TripScene } from '../model/tripScene';
import { DriverMap, type MapLabels } from './map/LazyDriverMap';
import type { TripGeo } from './useTripScene';

interface TripMapContextValue {
  /** Вернуть камеру к машине и снова следовать за ней («Моё место»). */
  readonly recenter: () => void;
  /** Камера следует сама (водитель карту не двигал). */
  readonly following: boolean;
  /** Сверху занято плашкой статуса, px — шторка туда не заходит. */
  readonly topReserve: number;
  readonly setTopReserve: (px: number) => void;
  /** Снизу закрыто шторкой с кнопкой, px. */
  readonly setCover: (px: number) => void;
  /** Вкладка «Рейс» на экране. */
  readonly active: boolean;
}

const TripMapContext = createContext<TripMapContextValue | null>(null);

export function useTripMap(): TripMapContextValue {
  const value = useContext(TripMapContext);
  if (!value) throw new Error('useTripMap: нет TripMapLayout выше по дереву');
  return value;
}

/** Высота меню разделов, если оболочка её не задала. */
const TABBAR_FALLBACK = 'calc(57px + env(safe-area-inset-bottom, 0px))';

export interface TripMapLayoutProps {
  readonly geo: TripGeo | null;
  readonly scene: TripScene | null;
  readonly labels: MapLabels;
  readonly plate: string | null;
  readonly vehicleType: VehicleType | null;
  readonly materials: Parameters<typeof DriverMap>[0]['materials'];
  /** Вкладка «Рейс» на экране; false — скрыта под другим разделом, но жива. */
  readonly active: boolean;
  readonly children: ReactNode;
}

export function TripMapLayout({ geo, scene, labels, plate, vehicleType, materials, active, children }: TripMapLayoutProps) {
  const [topReserve, setTopReserve] = useState(72);
  const [cover, setCover] = useState(0);
  const [following, setFollowing] = useState(true);
  const [recenterSignal, setRecenterSignal] = useState(0);
  const recenter = useCallback(() => setRecenterSignal((n) => n + 1), []);
  const value = useMemo(
    () => ({ recenter, following, topReserve, setTopReserve, setCover, active }),
    [recenter, following, topReserve, active],
  );

  return (
    <>
      <div
        aria-hidden={active ? undefined : true}
        inert={!active}
        className={cn('fixed inset-x-0 top-0 overflow-clip bg-surface-2', !active && 'invisible')}
        style={{ bottom: `var(--driver-tabbar-h, ${TABBAR_FALLBACK})` }}
      >
        {geo && scene ? (
          <DriverMap
            className="absolute inset-0"
            site={geo.site}
            materials={materials}
            scene={scene}
            labels={labels}
            insetTop={topReserve}
            insetBottom={cover}
            plate={plate}
            vehicleType={vehicleType}
            recenterSignal={recenterSignal}
            onFollowChange={setFollowing}
            active={active}
          />
        ) : (
          <div aria-hidden="true" className="drv-static-map absolute inset-0" />
        )}
        <TripMapContext.Provider value={value}>{children}</TripMapContext.Provider>
      </div>
      {/* Меню разделов рисует оболочка (DriverShell) и сама ставит --driver-tabbar-h. */}
    </>
  );
}
