/**
 * «Установить приложение» (PWA). Chrome на Android присылает событие beforeinstallprompt один раз
 * и рано — ловим его при загрузке и откладываем: свою подсказку покажем после первой записи, когда
 * водитель уже понял, зачем ему приложение. На iPhone такого события нет — там подсказка словами
 * («Поделиться» → «На экран «Домой»»). Установленное приложение (запуск без адресной строки) —
 * подсказку не показываем.
 */
import { useSyncExternalStore } from 'react';

interface BeforeInstallPromptEvent extends Event {
  prompt(): Promise<void>;
  readonly userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

export type InstallState = 'prompt' | 'ios' | 'installed' | 'unavailable';

let deferred: BeforeInstallPromptEvent | null = null;
let installed = false;
let captured = false;
const listeners = new Set<() => void>();

function notify(): void {
  for (const listener of listeners) listener();
}

/**
 * Манифест PWA подключается только в приложении водителя (index.html — при загрузке с /driver).
 * Пришли на /driver переходом внутри сайта (с главной) — подключаем здесь: иначе установить нельзя.
 */
function ensureManifestLink(): void {
  if (document.querySelector('link[rel="manifest"]')) return;
  const link = document.createElement('link');
  link.rel = 'manifest';
  link.href = '/manifest.webmanifest';
  document.head.appendChild(link);
}

export function capturePwaInstall(): void {
  if (captured || typeof window === 'undefined') return;
  captured = true;
  ensureManifestLink();
  window.addEventListener('beforeinstallprompt', (event) => {
    // Без этого Chrome сам покажет полоску «Установить» в первые секунды — раньше, чем нужно.
    event.preventDefault();
    deferred = event as BeforeInstallPromptEvent;
    notify();
  });
  window.addEventListener('appinstalled', () => {
    deferred = null;
    installed = true;
    notify();
  });
}

function isStandalone(): boolean {
  const iosStandalone = (navigator as Navigator & { standalone?: boolean }).standalone === true;
  return iosStandalone || window.matchMedia('(display-mode: standalone)').matches;
}

function isIos(): boolean {
  const ua = navigator.userAgent;
  // iPadOS выдаёт себя за Mac, но у него есть касания.
  return /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
}

function readState(): InstallState {
  if (typeof window === 'undefined') return 'unavailable';
  if (installed || isStandalone()) return 'installed';
  if (deferred) return 'prompt';
  return isIos() ? 'ios' : 'unavailable';
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function useInstallState(): InstallState {
  return useSyncExternalStore(subscribe, readState, () => 'unavailable');
}

/** Показать системное окно установки. true — водитель согласился. */
export async function promptInstall(): Promise<boolean> {
  const event = deferred;
  if (!event) return false;
  deferred = null;
  notify();
  await event.prompt();
  const { outcome } = await event.userChoice;
  return outcome === 'accepted';
}
