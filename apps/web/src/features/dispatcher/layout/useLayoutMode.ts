/**
 * Раскладка экрана диспетчера по ширине окна:
 *   wide    ≥ 1440 px — карта и правая панель рядом (мониторы диспетчерской, проектор 1920);
 *   medium  1024–1439 — то же, но панель можно свернуть и отдать карте всю ширину (ноутбук 1366, /split);
 *   compact < 1024    — карта на весь экран, панели — в нижнем листе с вкладками (планшет, телефон).
 * Плюс сворачивание панели на medium — запоминается в браузере.
 */
import { useCallback, useState, useSyncExternalStore } from 'react';
import { readStorage, writeStorage } from '@/lib/storage';

export type LayoutMode = 'wide' | 'medium' | 'compact';

const WIDE_QUERY = '(min-width: 1440px)';
const MEDIUM_QUERY = '(min-width: 1024px)';

function subscribe(onChange: () => void): () => void {
  const queries = [window.matchMedia(WIDE_QUERY), window.matchMedia(MEDIUM_QUERY)];
  for (const q of queries) q.addEventListener('change', onChange);
  return () => {
    for (const q of queries) q.removeEventListener('change', onChange);
  };
}

function snapshot(): LayoutMode {
  if (window.matchMedia(WIDE_QUERY).matches) return 'wide';
  if (window.matchMedia(MEDIUM_QUERY).matches) return 'medium';
  return 'compact';
}

export function useLayoutMode(): LayoutMode {
  return useSyncExternalStore(subscribe, snapshot, () => 'wide');
}

const PANEL_KEY = 'tz.dispatcher.panelCollapsed';

/** Свёрнута ли правая панель на ноутбуке (по умолчанию — развёрнута). */
export function usePanelCollapsed(): [boolean, (collapsed: boolean) => void] {
  const [collapsed, setCollapsed] = useState(() => readStorage(PANEL_KEY) === '1');
  const update = useCallback((next: boolean) => {
    setCollapsed(next);
    writeStorage(PANEL_KEY, next ? '1' : '0');
  }, []);
  return [collapsed, update];
}
