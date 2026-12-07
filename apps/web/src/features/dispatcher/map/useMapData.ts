/**
 * Данные для карты из снимка диспетчера и живых потоков: рейсы, тревоги, весы (живой вес — из стора,
 * он свежее снимка), шлагбаум, скорость демо-часов. Объект пересобирается только когда что-то из этого
 * действительно изменилось — карта не дёргается на каждый рендер и на каждый тик весов.
 */
import type { ScaleStateDTO } from '@tz/shared';
import { useMemo } from 'react';
import type { TruckInput } from '@/features/map';
import { ON_PLATFORM_KG } from '@/features/map/site/stations';
import { useBootstrap } from '@/lib/bootstrap';
import { useClock, useLive } from '@/lib/store';
import { useDispatcherData } from '../data/snapshot';

/** Показания весов: из живого потока, а если его ещё не было — из снимка. */
export function useScales(): Readonly<Record<string, ScaleStateDTO | undefined>> {
  const { snapshot } = useDispatcherData();
  const live = useLive((s) => s.scales);
  return useMemo(() => {
    const merged: Record<string, ScaleStateDTO> = {};
    for (const scale of snapshot.scales) merged[scale.id] = scale;
    for (const [id, scale] of Object.entries(live)) {
      const known = merged[id];
      if (!known || scale.updatedAt >= known.updatedAt) merged[id] = scale;
    }
    return merged;
  }, [snapshot.scales, live]);
}

type Scales = Readonly<Record<string, ScaleStateDTO | undefined>>;

/**
 * Что из показаний весов видит карта: машина на платформе, связь, вес (только пока машина на платформе —
 * он в подписи весовой) и название. Тики терминала с тем же весом (стабильно, датчики, время) карту не трогают.
 */
export function mapScalesKey(scales: Scales): string {
  return Object.entries(scales)
    .map(([id, s]) => (s ? `${id}|${s.visitId ?? ''}|${s.online ? 1 : 0}|${s.visitId !== null && s.kg >= ON_PLATFORM_KG ? s.kg : 0}|${JSON.stringify(s.name)}` : `${id}|-`))
    .sort()
    .join(';');
}

/** Весы для карты: тот же объект, пока не изменилось то, что карта показывает (mapScalesKey). */
function useMapScales(): Scales {
  const scales = useScales();
  const key = mapScalesKey(scales);
  // Зависимость — только ключ: новый объект весов с тем же ключом карте не нужен.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  return useMemo(() => scales, [key]);
}

export function useTruckInput(): TruckInput {
  const { snapshot } = useDispatcherData();
  const { settings } = useBootstrap();
  const scales = useMapScales();
  const speed = useClock()?.dto.speed ?? 1;
  return useMemo(
    () => ({
      visits: snapshot.visits,
      alerts: snapshot.alerts,
      scales,
      gates: snapshot.gates,
      settings: { pLateThreshold: settings.pLateThreshold, graceMin: settings.graceMin },
      clockSpeed: speed,
    }),
    [snapshot.visits, snapshot.alerts, snapshot.gates, scales, settings.pLateThreshold, settings.graceMin, speed],
  );
}
