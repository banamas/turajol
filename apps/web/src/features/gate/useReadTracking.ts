/**
 * Локальное состояние поста КПП, которого нет на сервере:
 *  - какое чтение ждёт решения охранника (подтвердить / отказать / оформить без записи);
 *  - снимки номеров и полная задержка «первый кадр → решение» для чтений с веб-камеры этого компьютера;
 *  - последние известные данные визитов (ожидаемые + пришедшие событиями), чтобы показать запись по чтению.
 */
import type { PlateReadDTO, VisitDTO } from '@tz/shared';
import { useCallback, useMemo, useState } from 'react';
import { useServerEvent } from '@/lib/realtime';
import { getPlantNow } from '@/lib/store';
import { needsOperator } from './readMeta';

/** Чтение старше этого (по времени завода) при открытии экрана уже не считаем ожидающим решения. */
const PENDING_MAX_AGE_MS = 10 * 60_000;

export interface WebcamExtras {
  snapshot: string;
  /** Полная задержка с первого кадра до ответа сервера, мс. */
  latencyMs: number;
}

export function useReadTracking(gateId: string, lastRead: PlateReadDTO | null) {
  const [pending, setPending] = useState<PlateReadDTO | null>(null);
  const [dismissedIds, setDismissedIds] = useState<ReadonlySet<string>>(() => new Set());
  const [extras, setExtras] = useState<ReadonlyMap<string, WebcamExtras>>(() => new Map());

  const track = useCallback((read: PlateReadDTO) => {
    if (needsOperator(read)) {
      setPending(read);
      return;
    }
    // Тот же номер прошёл (охранник решил или камера перечитала) — ждать больше нечего.
    setPending((current) =>
      current && (current.id === read.id || current.plate === read.plate) ? null : current,
    );
  }, []);

  useServerEvent('plate_read', (read) => {
    if (read.gateId === gateId) track(read);
  });

  const resolve = useCallback((readId: string) => {
    setDismissedIds((ids) => new Set(ids).add(readId));
    setPending((current) => (current?.id === readId ? null : current));
  }, []);

  const rememberWebcam = useCallback((readId: string, value: WebcamExtras) => {
    setExtras((map) => new Map(map).set(readId, value));
  }, []);

  // Если экран открыли, когда последнее чтение ещё ждёт охранника, — показываем его.
  const restored =
    lastRead &&
    needsOperator(lastRead) &&
    !dismissedIds.has(lastRead.id) &&
    getPlantNow() - lastRead.at < PENDING_MAX_AGE_MS
      ? lastRead
      : null;
  const current = pending && !dismissedIds.has(pending.id) ? pending : restored;

  return { pending: current, track, resolve, extras, rememberWebcam };
}

/** Визиты, которые экран уже видел: из списка ожидаемых и из событий `visit`. */
export function useKnownVisits(expected: readonly VisitDTO[] | undefined) {
  const [seen, setSeen] = useState<ReadonlyMap<string, VisitDTO>>(() => new Map());
  useServerEvent('visit', (visit) => {
    setSeen((map) => (map.has(visit.id) || map.size < 500 ? new Map(map).set(visit.id, visit) : map));
  });
  const remember = useCallback((visit: VisitDTO) => setSeen((map) => new Map(map).set(visit.id, visit)), []);
  const byId = useMemo(() => {
    const map = new Map(seen);
    // Список ожидаемых перезапрашивается после каждого события `visit`, поэтому он не старее событий.
    for (const visit of expected ?? []) map.set(visit.id, visit);
    return map;
  }, [seen, expected]);
  return { byId, remember };
}
