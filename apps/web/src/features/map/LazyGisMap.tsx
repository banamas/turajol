/**
 * Ленивая загрузка карты: MapLibre и подложка — отдельный кусок сборки. Пока он грузится,
 * на месте карты — подпись «Загружаем карту…», остальной экран уже работает.
 */
import { lazy, Suspense } from 'react';
import { useT } from '@/lib/i18n';
import { cn, Spinner } from '@/ui';
import type { GisMapProps } from './GisMap';

const GisMapImpl = lazy(() => import('./GisMap').then((m) => ({ default: m.GisMap })));

function MapLoading({ className }: { className?: string }) {
  const t = useT();
  return (
    <div className={cn('grid place-items-center bg-surface-2 text-primary', className ?? 'relative')}>
      <Spinner size="lg" label={t('map.loading')} />
    </div>
  );
}

export function GisMap(props: GisMapProps) {
  return (
    <Suspense fallback={<MapLoading className={props.className} />}>
      <GisMapImpl {...props} />
    </Suspense>
  );
}
