import type { StaffUserDTO } from '@tz/shared';
import { createContext, useContext } from 'react';
import { api, type ApiCaller } from '../api';
import type { Audience } from './tokens';

export interface AuthContextValue {
  audience: Audience;
  /** null — не вошёл (водитель ещё не подтвердил телефон) или токен истёк. */
  token: string | null;
  /** Сотрудник, под которым выполнен вход (у водителя — null; профиль водителя — запрос ['me']). */
  user: StaffUserDTO | null;
  /** Сохранить токен после входа (authVerify у водителя, authStaff у персонала). */
  signIn: (token: string, user?: StaffUserDTO | null) => void;
  signOut: () => void;
  /** api(), который сам подставляет токен этой зоны и стирает его при 401. */
  api: ApiCaller;
}

export const AuthContext = createContext<AuthContextValue | null>(null);

export function useOptionalAuth(): AuthContextValue | null {
  return useContext(AuthContext);
}

export function useAuth(): AuthContextValue {
  const value = useContext(AuthContext);
  if (!value) throw new Error('useAuth() вызван вне <AuthScope> — оберните маршрут в зону авторизации');
  return value;
}

/** api, привязанный к токену текущей зоны; вне зоны — публичный вызов без токена. */
export function useApi(): ApiCaller {
  return useContext(AuthContext)?.api ?? api;
}
