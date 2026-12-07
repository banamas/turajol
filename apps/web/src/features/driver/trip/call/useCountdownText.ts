/**
 * Подпись обратного отсчёта (вызов на КПП, «Можно заехать раньше»). На ускоренных часах демо
 * секунды прыгают по 10 — «2:10» через 5 с после «3:00» сбивает с толку; тогда показываем целые
 * минуты («12 мин»). В реальном времени — минуты и секунды («8:42»).
 */
import { MINUTE } from '@tz/shared';
import { useCallback } from 'react';
import { useClock } from '@/lib/store';
import { useFormat } from '@/lib/useFormat';

export function clockText(ms: number): string {
  const total = Math.max(0, Math.ceil(ms / 1000));
  const minutes = Math.floor(total / 60);
  const seconds = total % 60;
  return `${minutes}:${String(seconds).padStart(2, '0')}`;
}

export function useCountdownText(): (ms: number) => string {
  const f = useFormat();
  const speed = useClock()?.dto.speed ?? 1;
  return useCallback(
    (ms: number) => (speed > 1 ? f.duration(Math.max(0, Math.ceil(ms / MINUTE)) * MINUTE) : clockText(ms)),
    [f, speed],
  );
}
