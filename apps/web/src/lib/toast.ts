/**
 * Очередь всплывающих уведомлений (без React-контекста: вызывать можно откуда угодно,
 * в том числе из обработчиков мутаций). Показывает их компонент ToastProvider из '@/ui'.
 */
import { useSyncExternalStore } from 'react';
import { createStore } from './store';

export type ToastTone = 'info' | 'success' | 'warning' | 'danger';

export interface ToastAction {
  label: string;
  onClick: () => void;
}

export interface ToastInput {
  title: string;
  description?: string;
  tone?: ToastTone;
  action?: ToastAction;
  /** Мс до автоскрытия; Infinity — пока не закроют. По умолчанию 5 с, для ошибок 8 с. */
  duration?: number;
}

export interface ToastItem extends Required<Pick<ToastInput, 'title' | 'tone' | 'duration'>> {
  id: number;
  description?: string;
  action?: ToastAction;
}

/** Больше трёх одновременно человек не прочитает — старые уходят. */
const MAX_VISIBLE = 3;
const DEFAULT_DURATION_MS = 5_000;
const ERROR_DURATION_MS = 8_000;

const toastStore = createStore<readonly ToastItem[]>([]);
let nextId = 1;

function show(input: ToastInput): number {
  const tone = input.tone ?? 'info';
  const item: ToastItem = {
    id: nextId++,
    title: input.title,
    description: input.description,
    action: input.action,
    tone,
    duration: input.duration ?? (tone === 'danger' ? ERROR_DURATION_MS : DEFAULT_DURATION_MS),
  };
  toastStore.setState((items) => [...items, item].slice(-MAX_VISIBLE));
  return item.id;
}

function dismiss(id: number): void {
  toastStore.setState((items) => (items.some((t) => t.id === id) ? items.filter((t) => t.id !== id) : items));
}

type ToneShortcut = (title: string, options?: Omit<ToastInput, 'title' | 'tone'>) => number;

const shortcut =
  (tone: ToastTone): ToneShortcut =>
  (title, options) =>
    show({ ...options, title, tone });

export const toast = {
  show,
  dismiss,
  info: shortcut('info'),
  success: shortcut('success'),
  warning: shortcut('warning'),
  error: shortcut('danger'),
};

export type ToastApi = typeof toast;

export function useToast(): ToastApi {
  return toast;
}

export function useToastItems(): readonly ToastItem[] {
  return useSyncExternalStore(toastStore.subscribe, toastStore.getState, toastStore.getState);
}
