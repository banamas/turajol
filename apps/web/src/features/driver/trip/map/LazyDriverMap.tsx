/**
 * Карта рейса грузится отдельным куском сборки (MapLibre ≈ 800 КБ): шторка и статус видны сразу,
 * пока карта грузится — простая схема маршрута. Кусок не загрузился (нет сети и его нет в кэше) —
 * та же схема остаётся вместо карты, приложение работает.
 */
import { Component, lazy, Suspense, type ReactNode } from 'react';
import type { DriverMapProps } from './DriverMap';
import { StaticTripMap } from './StaticTripMap';

const DriverMapImpl = lazy(() => import('./DriverMap'));

interface BoundaryProps {
  readonly fallback: ReactNode;
  readonly children: ReactNode;
}

/** Ошибка загрузки куска или внутри карты — не роняем экран рейса. */
class MapBoundary extends Component<BoundaryProps, { failed: boolean }> {
  override state = { failed: false };

  static getDerivedStateFromError(): { failed: boolean } {
    return { failed: true };
  }

  override componentDidCatch(error: unknown): void {
    console.warn('[driver-map] карта недоступна — показываем схему', error);
  }

  override render(): ReactNode {
    return this.state.failed ? this.props.fallback : this.props.children;
  }
}

export function DriverMap(props: DriverMapProps) {
  const fallback = <StaticTripMap scene={props.scene} gate={props.site.gate} className={props.className} />;
  return (
    <MapBoundary fallback={fallback}>
      <Suspense fallback={fallback}>
        <DriverMapImpl {...props} />
      </Suspense>
    </MapBoundary>
  );
}

export type { DriverMapProps } from './DriverMap';
export type { MapLabels } from './DriverMapController';
