import type { StaffUserDTO } from '@tz/shared';
import { useQueryClient } from '@tanstack/react-query';
import { useCallback, useEffect, useMemo, useSyncExternalStore, type ReactNode } from 'react';
import { createApiClient } from '../api';
import { qk } from '../queryKeys';
import { AuthContext, type AuthContextValue } from './context';
import {
  clearToken,
  isUsableToken,
  readRawToken,
  readStaffUser,
  readUsableToken,
  saveToken,
  subscribeTokens,
  type Audience,
} from './tokens';

/** Попросить сервис-воркер забыть офлайн-копии ответов API (данные прошлого водителя). */
function clearOfflineApiCache(): void {
  if (!('serviceWorker' in navigator)) return;
  navigator.serviceWorker.controller?.postMessage({ type: 'clear-api-cache' });
}

/**
 * Зона авторизации: всё внутри работает от имени одной роли (свой токен, свой api()).
 * Сама зона ничего не рисует: экран входа персонала — StaffGate в app/, вход водителя — в фиче водителя.
 */
export function AuthScope({ audience, children }: { audience: Audience; children: ReactNode }) {
  const queryClient = useQueryClient();
  const rawToken = useSyncExternalStore(
    subscribeTokens,
    () => readRawToken(audience),
    () => null,
  );
  const token = rawToken !== null && isUsableToken(rawToken) ? rawToken : null;

  // Истёкший токен стираем, чтобы и соседние вкладки увидели выход.
  useEffect(() => {
    if (rawToken !== null && token === null) clearToken(audience);
  }, [audience, rawToken, token]);

  const user = useMemo(() => (token ? readStaffUser(audience) : null), [audience, token]);

  const api = useMemo(
    () =>
      createApiClient({
        getToken: () => readUsableToken(audience),
        onUnauthorized: (rejected) => {
          if (readRawToken(audience) === rejected) clearToken(audience);
        },
      }),
    [audience],
  );

  const forgetPersonalData = useCallback(() => {
    queryClient.removeQueries({ queryKey: qk.me });
    if (audience === 'driver') queryClient.removeQueries({ queryKey: qk.driver.all });
  }, [audience, queryClient]);

  const signIn = useCallback(
    (nextToken: string, nextUser?: StaffUserDTO | null) => {
      forgetPersonalData();
      saveToken(audience, nextToken, nextUser);
    },
    [audience, forgetPersonalData],
  );

  const signOut = useCallback(() => {
    clearToken(audience);
    forgetPersonalData();
    if (audience === 'driver') clearOfflineApiCache();
  }, [audience, forgetPersonalData]);

  const value = useMemo<AuthContextValue>(
    () => ({ audience, token, user, signIn, signOut, api }),
    [audience, token, user, signIn, signOut, api],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
