import { LANGS, type Lang } from '@tz/shared';
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { readStorage, writeStorage } from '../storage';
import { translate, type TFunction } from './translate';

const LANG_STORAGE_KEY = 'tz.lang';
const DEFAULT_LANG: Lang = 'ru';

export function isLang(value: unknown): value is Lang {
  return typeof value === 'string' && (LANGS as readonly string[]).includes(value);
}

export function readStoredLang(): Lang {
  const stored = readStorage(LANG_STORAGE_KEY);
  return isLang(stored) ? stored : DEFAULT_LANG;
}

interface I18nContextValue {
  lang: Lang;
  setLang: (lang: Lang) => void;
  t: TFunction;
}

function createValue(lang: Lang, setLang: (lang: Lang) => void): I18nContextValue {
  return { lang, setLang, t: (key, params) => translate(lang, key, params) };
}

/**
 * Значение по умолчанию работает и без провайдера (например, в аварийном экране ErrorBoundary,
 * который стоит выше I18nProvider): язык берётся из localStorage, переключение недоступно.
 */
const I18nContext = createContext<I18nContextValue>(createValue(readStoredLang(), () => undefined));

export function I18nProvider({ children }: { children: ReactNode }) {
  const [lang, setLangState] = useState<Lang>(readStoredLang);

  const setLang = useCallback((next: Lang) => {
    writeStorage(LANG_STORAGE_KEY, next);
    setLangState(next);
  }, []);

  useEffect(() => {
    document.documentElement.lang = lang;
  }, [lang]);

  const value = useMemo(() => createValue(lang, setLang), [lang, setLang]);
  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

/** t(key, params) для текущего языка. */
export function useT(): TFunction {
  return useContext(I18nContext).t;
}

export function useLang(): { lang: Lang; setLang: (lang: Lang) => void } {
  const { lang, setLang } = useContext(I18nContext);
  return { lang, setLang };
}
