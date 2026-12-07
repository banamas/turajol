import { useCallback } from 'react';
import { useAuth } from '@/lib/auth';
import { departuresActions } from '../storage/departures';
import { clearOfflineCache } from '../storage/offlineCache';
import { outboxActions } from '../storage/outbox';
import { prefsActions } from '../storage/prefs';

/**
 * Выход водителя: кроме токена стираем всё личное на телефоне — офлайн-копию рейса, неотправленные
 * нажатия, последнюю машину, запомненное время выезда. Телефон бывает общим (сменщик, родственник). Язык и тема остаются.
 */
export function useDriverSignOut(): () => void {
  const { signOut } = useAuth();
  return useCallback(() => {
    clearOfflineCache();
    outboxActions.clear();
    departuresActions.clear();
    prefsActions.forgetAccount();
    signOut();
  }, [signOut]);
}
