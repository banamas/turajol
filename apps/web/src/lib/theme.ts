/**
 * Тема оформления: светлая, тёмная (ночная) или как в системе. Хранится в localStorage 'tz.theme',
 * применяется атрибутом <html data-theme>. Начальное значение ставит скрипт в index.html — до отрисовки.
 */
import { useSyncExternalStore } from 'react';
import { readStorage, writeStorage } from './storage';

export type ThemeMode = 'light' | 'dark' | 'auto';
export type ResolvedTheme = 'light' | 'dark';

const STORAGE_KEY = 'tz.theme';
const DARK_QUERY = '(prefers-color-scheme: dark)';

function isThemeMode(value: unknown): value is ThemeMode {
  return value === 'light' || value === 'dark' || value === 'auto';
}

export function readThemeMode(): ThemeMode {
  const stored = readStorage(STORAGE_KEY);
  return isThemeMode(stored) ? stored : 'light';
}

function systemPrefersDark(): boolean {
  return typeof window !== 'undefined' && window.matchMedia(DARK_QUERY).matches;
}

export function resolveTheme(mode: ThemeMode): ResolvedTheme {
  if (mode === 'auto') return systemPrefersDark() ? 'dark' : 'light';
  return mode;
}

const listeners = new Set<() => void>();

function applyTheme(): void {
  document.documentElement.dataset.theme = resolveTheme(readThemeMode());
  for (const listener of listeners) listener();
}

export function setThemeMode(mode: ThemeMode): void {
  writeStorage(STORAGE_KEY, mode);
  applyTheme();
}

/** Следить за системной темой (режим «как в системе»). Вызывается один раз при старте. */
export function initTheme(): void {
  applyTheme();
  window.matchMedia(DARK_QUERY).addEventListener('change', applyTheme);
}

function readAppliedTheme(): ResolvedTheme {
  return document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light';
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function useTheme(): { mode: ThemeMode; resolved: ResolvedTheme; setMode: (mode: ThemeMode) => void } {
  const mode = useSyncExternalStore(subscribe, readThemeMode, () => 'light' as const);
  const resolved = useSyncExternalStore(subscribe, readAppliedTheme, () => 'light' as const);
  return { mode, resolved, setMode: setThemeMode };
}
