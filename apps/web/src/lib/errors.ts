/**
 * Человеческий текст для любой ошибки: коды ApiError → ключи common.errors.*.
 */
import { useCallback } from 'react';
import { isApiError } from './api';
import { useT, type TKey } from './i18n';

export function errorMessageKey(error: unknown): TKey {
  if (!isApiError(error)) return 'common.errors.title';
  return `common.errors.${error.code}`;
}

/** (error) => локализованный текст, пригодный для тоста или подписи под формой. */
export function useErrorMessage(): (error: unknown) => string {
  const t = useT();
  return useCallback((error: unknown) => t(errorMessageKey(error)), [t]);
}
