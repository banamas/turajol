/**
 * Тема водителя: светлая всегда — и днём, и вечером (на солнце и в кабине читается лучше); тёмная —
 * только если водитель сам выбрал её в профиле. Никаких автоматических переключений посреди сценария.
 * Настройка живёт только в приложении водителя (общая тема персонала tz.theme не меняется):
 * ставим <html data-theme> и цвет системной строки, пока открыт экран водителя, и возвращаем общие,
 * когда он закрыт.
 */
import { useLayoutEffect, useSyncExternalStore } from 'react';
import { readThemeMode, resolveTheme, type ResolvedTheme } from '@/lib/theme';
import { usePrefs } from '../storage/prefs';

const DARK_QUERY = '(prefers-color-scheme: dark)';

/** Цвет строки состояния и адресной строки — как шапка приложения (токен --color-surface). */
const SURFACE_COLOR: Readonly<Record<ResolvedTheme, string>> = { light: '#ffffff', dark: '#161b22' };

function subscribeSystemTheme(listener: () => void): () => void {
  const media = window.matchMedia(DARK_QUERY);
  media.addEventListener('change', listener);
  return () => media.removeEventListener('change', listener);
}

function useSystemPrefersDark(): boolean {
  return useSyncExternalStore(
    subscribeSystemTheme,
    () => window.matchMedia(DARK_QUERY).matches,
    () => false,
  );
}

function themeColorMeta(): HTMLMetaElement | null {
  return document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
}

export function useDriverTheme(): ResolvedTheme {
  const theme = usePrefs((prefs) => prefs.theme);
  const systemDark = useSystemPrefersDark();

  // Первым: запомнить цвет строки персонала до того, как его заменит тема водителя, и вернуть всё при уходе.
  useLayoutEffect(() => {
    const meta = themeColorMeta();
    const staffColor = meta?.getAttribute('content') ?? null;
    return () => {
      document.documentElement.dataset.theme = resolveTheme(readThemeMode());
      if (meta && staffColor !== null) meta.setAttribute('content', staffColor);
    };
  }, []);

  // systemDark в зависимостях: общий обработчик темы (lib/theme) при смене системной темы
  // переписывает атрибут — после него ставим тему водителя заново.
  useLayoutEffect(() => {
    document.documentElement.dataset.theme = theme;
    themeColorMeta()?.setAttribute('content', SURFACE_COLOR[theme]);
  }, [theme, systemDark]);

  return theme;
}
