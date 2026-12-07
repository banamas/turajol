/**
 * Ждёт, пока взведённый сбой сработает (см. armedFaults.ts), и сообщает пульту машину и место.
 * Источник — события сервера `scale` и `gate`; последнее состояние каждого места храним, чтобы
 * сбой, случившийся раньше ответа на запуск сценария (стрела уже была поднята), тоже засчитался.
 */
import { useCallback, useEffect, useRef } from 'react';
import { useServerEvent } from '@/lib/realtime';
import { liveStore } from '@/lib/store';
import {
  ARMED_WATCH_MS,
  FAULT_CONFIRM_MS,
  gateFaultHit,
  matchWatch,
  sameHit,
  scaleFaultHit,
  type ArmedWatch,
  type FaultHit,
} from './armedFaults';
import type { ArmedPlace } from './scenarioMeta';

export interface FaultFired extends FaultHit {
  /** id взведения (запись журнала пульта). */
  id: number;
}

export function useArmedFaults(onFired: (fired: FaultFired) => void) {
  const onFiredRef = useRef(onFired);
  useEffect(() => {
    onFiredRef.current = onFired;
  });
  const watches = useRef<ArmedWatch[]>([]);
  /** Последний признак сбоя по месту ('scale:wb1', 'gate:g1'); null — сбоя нет. */
  const latest = useRef(new Map<string, FaultHit | null>());
  const timers = useRef(new Map<string, number>());

  const clearTimer = useCallback((key: string) => {
    const timer = timers.current.get(key);
    if (timer !== undefined) window.clearTimeout(timer);
    timers.current.delete(key);
  }, []);

  const consider = useCallback(
    (key: string, hit: FaultHit | null) => {
      const before = latest.current.get(key);
      latest.current.set(key, hit);
      if (!hit || !sameHit(before, hit)) clearTimer(key);
      if (!hit || timers.current.has(key)) return;
      if (!matchWatch(watches.current, hit, Date.now())) return;
      const timer = window.setTimeout(() => {
        timers.current.delete(key);
        const current = latest.current.get(key);
        if (!current || !sameHit(current, hit)) return;
        const watch = matchWatch(watches.current, current, Date.now());
        if (!watch) return;
        watches.current = watches.current.filter((item) => item.id !== watch.id);
        onFiredRef.current({ ...current, id: watch.id });
      }, FAULT_CONFIRM_MS);
      timers.current.set(key, timer);
    },
    [clearTimer],
  );

  useServerEvent('scale', (state) => consider(`scale:${state.id}`, scaleFaultHit(state)));
  useServerEvent('gate', (state) => consider(`gate:${state.gateId}`, gateFaultHit(state)));
  useServerEvent('reset', () => {
    watches.current = [];
    for (const key of [...timers.current.keys()]) clearTimer(key);
    latest.current.clear();
  });

  useEffect(() => {
    const pending = timers.current;
    return () => {
      for (const timer of pending.values()) window.clearTimeout(timer);
      pending.clear();
    };
  }, []);

  /** Взвести ожидание; сбой, который уже виден, начинает подтверждаться сразу. */
  const arm = useCallback(
    (id: number, place: ArmedPlace) => {
      watches.current = [...watches.current, { id, place, until: Date.now() + ARMED_WATCH_MS }];
      if (place === 'scale') {
        for (const state of Object.values(liveStore.getState().scales)) {
          if (!latest.current.has(`scale:${state.id}`))
            latest.current.set(`scale:${state.id}`, scaleFaultHit(state));
        }
      }
      for (const [key, hit] of [...latest.current.entries()]) {
        if (hit?.place === place) consider(key, hit);
      }
    },
    [consider],
  );

  return { arm };
}
