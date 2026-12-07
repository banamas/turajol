/**
 * Данные и действия весовой: живой вес (поток `scale` в lib/store), очередь, последние взвешивания,
 * назначение машины на платформу и фиксация веса.
 */
import { endpoints, type ResOf, type ScaleStateDTO, type VisitDTO } from '@tz/shared';
import { useCallback, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router';
import { useBootstrap } from '@/lib/bootstrap';
import { useApiMutation, useApiQuery } from '@/lib/query';
import { qk } from '@/lib/queryKeys';
import { useServerEvent } from '@/lib/realtime';
import { readStorage, writeStorage } from '@/lib/storage';
import { useScaleReading } from '@/lib/store';
import { lastWeighedAt } from './weighing';

export type ScaleData = ResOf<typeof endpoints.scaleState>;

const STORAGE_KEY = 'tz.scale.selected';

/** Весы: ?scale=<id> в адресе → последние выбранные на этом компьютере → первые весы завода. */
export function useScaleSelection(): { scaleId: string | null; select: (id: string) => void } {
  const { scales } = useBootstrap();
  const [params, setParams] = useSearchParams();
  const known = (id: string | null) => (id && scales.some((scale) => scale.id === id) ? id : null);
  const scaleId = known(params.get('scale')) ?? known(readStorage(STORAGE_KEY)) ?? scales[0]?.id ?? null;
  const select = useCallback(
    (id: string) => {
      writeStorage(STORAGE_KEY, id);
      setParams(
        (current) => {
          const next = new URLSearchParams(current);
          next.set('scale', id);
          return next;
        },
        { replace: true },
      );
    },
    [setParams],
  );
  return { scaleId, select };
}

export function useScaleData(scaleId: string) {
  return useApiQuery(
    qk.scale(scaleId),
    (api, signal) => api(endpoints.scaleState, { params: { id: scaleId }, signal }),
    {
      refetchInterval: 20_000,
    },
  );
}

/** Живое показание: поток SSE, а до первого события — состояние из запроса. */
export function useLiveScale(
  scaleId: string,
  fallback: ScaleStateDTO | undefined,
): ScaleStateDTO | undefined {
  const live = useScaleReading(scaleId);
  if (!live) return fallback;
  if (!fallback) return live;
  return live.updatedAt >= fallback.updatedAt ? live : fallback;
}

/**
 * Визиты, которые экран весовой видел: очередь, последние взвешивания и события `visit` этих весов.
 * Нужны, чтобы показать машину на платформе (сервер отдаёт её в `current`, события `visit` обновляют на лету).
 */
export function useScaleVisits(scaleId: string, data: ScaleData | undefined) {
  const [seen, setSeen] = useState<ReadonlyMap<string, VisitDTO>>(() => new Map());
  useServerEvent('visit', (visit) => {
    if (visit.weighbridgeId !== scaleId && !seen.has(visit.id)) return;
    setSeen((map) => new Map(map).set(visit.id, visit));
  });
  return useMemo(() => {
    const byId = new Map(seen);
    const fromServer = [
      ...(data?.recent ?? []),
      ...(data?.queue ?? []),
      ...(data?.current ? [data.current] : []),
    ];
    for (const visit of fromServer) byId.set(visit.id, visit);
    const recent = [...(data?.recent ?? [])].sort((a, b) => lastWeighedAt(b) - lastWeighedAt(a));
    return { byId, recent };
  }, [seen, data]);
}

export function useScaleActions(scaleId: string) {
  const invalidate = [qk.scale(scaleId)];
  const assign = useApiMutation(
    (api, visitId: string) => api(endpoints.scaleAssign, { params: { id: scaleId }, body: { visitId } }),
    { invalidate },
  );
  const capture = useApiMutation(
    (api, input: { visitId: string; manualKg: number | null }) =>
      api(endpoints.scaleCapture, {
        params: { id: scaleId },
        body: { visitId: input.visitId, manualKg: input.manualKg },
      }),
    { invalidate },
  );
  return { assign, capture };
}

export type ScaleActions = ReturnType<typeof useScaleActions>;
