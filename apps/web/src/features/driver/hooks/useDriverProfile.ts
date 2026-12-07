/**
 * Кто вошёл: профиль водителя (['me']) и устойчивый идентификатор для офлайн-копий.
 */
import { endpoints, type DriverDTO } from '@tz/shared';
import { useMemo } from 'react';
import { decodeToken, useAuth } from '@/lib/auth';
import { useApiQuery } from '@/lib/query';
import { qk } from '@/lib/queryKeys';

/** Профиль меняется редко (имя, язык, серия рейсов) — освежаем раз в минуту и после событий сервера. */
const PROFILE_STALE_MS = 60_000;

export function useDriverProfile() {
  const { token } = useAuth();
  return useApiQuery(qk.me, (api, signal) => api(endpoints.me, { signal }), {
    enabled: token !== null,
    staleTime: PROFILE_STALE_MS,
    select: (me): DriverDTO | null => (me.kind === 'driver' ? me.driver : null),
  });
}

/**
 * Идентификатор водителя для офлайн-копий (sub из токена). Если формат токена не распознан —
 * сам токен: он тоже уникален для входа и не даст показать чужой рейс на общем телефоне.
 */
export function useDriverSubject(): string | null {
  const { token } = useAuth();
  return useMemo(() => (token === null ? null : (decodeToken(token)?.sub ?? token)), [token]);
}
