/**
 * Тема, которая сейчас стоит на странице (<html data-theme>): её ставит оболочка водителя.
 * Карта рисуется в той же теме, что и интерфейс вокруг неё.
 */
import { useSyncExternalStore } from 'react';
import type { MapTheme } from '@/features/map/engine/palette';

function read(): MapTheme {
  return document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light';
}

function subscribe(listener: () => void): () => void {
  const observer = new MutationObserver(listener);
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
  return () => observer.disconnect();
}

export function useDocumentTheme(): MapTheme {
  return useSyncExternalStore(subscribe, read, () => 'light');
}
