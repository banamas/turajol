/**
 * Снимки настоящих камер (snapshot.kind 'url') сначала загружаем, потом показываем — экран никогда
 * не показывает «битую» картинку:
 *  - кадры, сохранённые сервером (/api/snapshots/…), отдаются только с токеном сотрудника (охрана,
 *    весовщик, диспетчер). <img> заголовок Authorization не шлёт, а ?token= в адресе оседал бы в
 *    журналах и истории — поэтому грузим запросом с токеном зоны и показываем через object URL.
 *    Заодно видно, почему кадра нет: 404 — удалён по сроку хранения, иначе — не загрузился;
 *  - ссылки самой камеры проверяем загрузкой в Image;
 *  - размер кадра берём из картинки, если камера его не прислала (width/height = 0).
 * Фото демо-библиотеки (/camera/…) показываем как есть.
 */
import { useEffect, useMemo, useState } from 'react';
import { useOptionalAuth } from '@/lib/auth';
import type { FrameSource } from './frameSource';

const PROTECTED_PREFIX = '/api/';

/** Почему кадра нет: удалён сервером по сроку хранения или не загрузился (сеть, камера, права). */
export type FrameFailure = 'expired' | 'failed';

export interface AuthorizedSource {
  /** Источник, готовый для <img>; null — кадра нет или он ещё грузится. */
  source: FrameSource | null;
  /** Кадр грузится — не пишем «камера не прислала кадр». */
  pending: boolean;
  /** Кадр не получить — на экране тёмное окно с объяснением. */
  failure: FrameFailure | null;
}

type LoadResult =
  { src: string; url: string; width: number; height: number } | { src: string; failure: FrameFailure };

class SnapshotHttpError extends Error {
  constructor(readonly status: number) {
    super(`Snapshot HTTP ${status}`);
  }
}

/** 404/410 — сервер удалил снимок по сроку хранения (или его не было); остальное — сбой загрузки. */
function failureOf(error: unknown): FrameFailure {
  return error instanceof SnapshotHttpError && (error.status === 404 || error.status === 410)
    ? 'expired'
    : 'failed';
}

/** Адрес для <img>: свой снимок — запросом с токеном (object URL), ссылка камеры — как есть. */
async function resolveUrl(
  src: string,
  token: string | null,
  signal: AbortSignal,
): Promise<{ url: string; owned: boolean }> {
  if (!src.startsWith(PROTECTED_PREFIX)) return { url: src, owned: false };
  const response = await fetch(src, { headers: token ? { Authorization: `Bearer ${token}` } : {}, signal });
  if (!response.ok) throw new SnapshotHttpError(response.status);
  return { url: URL.createObjectURL(await response.blob()), owned: true };
}

/** Картинка декодируется — значит, её можно показывать; заодно узнаём настоящий размер. */
function decodeImage(url: string, signal: AbortSignal): Promise<{ width: number; height: number }> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    const onAbort = () => {
      image.src = '';
      reject(new DOMException('Aborted', 'AbortError'));
    };
    signal.addEventListener('abort', onAbort, { once: true });
    image.onload = () => {
      signal.removeEventListener('abort', onAbort);
      resolve({ width: image.naturalWidth, height: image.naturalHeight });
    };
    image.onerror = () => {
      signal.removeEventListener('abort', onAbort);
      reject(new Error('Snapshot image cannot be decoded'));
    };
    image.src = url;
  });
}

export function useAuthorizedSource(source: FrameSource | null): AuthorizedSource {
  const token = useOptionalAuth()?.token ?? null;
  const src = source?.src ?? null;
  const remote = source?.remote ?? false;
  const [result, setResult] = useState<LoadResult | null>(null);

  useEffect(() => {
    if (!remote || src === null) return;
    const controller = new AbortController();
    let objectUrl: string | null = null;
    const load = async () => {
      try {
        const { url, owned } = await resolveUrl(src, token, controller.signal);
        // Кадр сменился, пока шёл запрос: очистка уже прошла — освобождаем object URL сами.
        if (controller.signal.aborted) {
          if (owned) URL.revokeObjectURL(url);
          return;
        }
        if (owned) objectUrl = url;
        const size = await decodeImage(url, controller.signal);
        if (!controller.signal.aborted) setResult({ src, url, ...size });
      } catch (error) {
        // Отмена при смене кадра — не ошибка.
        if (!controller.signal.aborted) setResult({ src, failure: failureOf(error) });
      }
    };
    void load();
    return () => {
      controller.abort();
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [remote, src, token]);

  const current = result !== null && result.src === src ? result : null;
  const resolved = useMemo((): FrameSource | null => {
    if (!source || !current || 'failure' in current) return null;
    return {
      ...source,
      src: current.url,
      width: source.width > 0 ? source.width : current.width,
      height: source.height > 0 ? source.height : current.height,
    };
  }, [source, current]);

  if (!source || !remote) return { source, pending: false, failure: null };
  const failure = current && 'failure' in current ? current.failure : null;
  return { source: resolved, pending: current === null, failure };
}
