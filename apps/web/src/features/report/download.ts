/**
 * Скачивание файла с API с токеном зоны авторизации (CSV отчёта, выгрузка в 1С).
 * Обычная ссылка <a href> не передаст заголовок Authorization, поэтому качаем через fetch и Blob.
 */
import { serializeQuery } from '@/lib/api';

export class DownloadError extends Error {
  override readonly name = 'DownloadError';
  constructor(readonly status: number) {
    super(`HTTP ${status}`);
  }
}

/** Имя файла из Content-Disposition (в том числе filename*=UTF-8''…), иначе — запасное. */
export function fileNameFrom(header: string | null, fallback: string): string {
  if (!header) return fallback;
  const encoded = /filename\*\s*=\s*UTF-8''([^;]+)/i.exec(header);
  if (encoded?.[1]) {
    try {
      return decodeURIComponent(encoded[1].trim());
    } catch {
      return fallback;
    }
  }
  const plain = /filename\s*=\s*"?([^";]+)"?/i.exec(header);
  return plain?.[1]?.trim() || fallback;
}

export interface DownloadRequest {
  path: `/api/${string}`;
  query: Record<string, string | undefined>;
  token: string | null;
  fallbackName: string;
}

export async function downloadFile({ path, query, token, fallbackName }: DownloadRequest): Promise<void> {
  const response = await fetch(path + serializeQuery(query), {
    headers: token ? { Authorization: `Bearer ${token}` } : {},
    credentials: 'same-origin',
  });
  if (!response.ok) throw new DownloadError(response.status);
  const blob = await response.blob();
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileNameFrom(response.headers.get('Content-Disposition'), fallbackName);
  document.body.appendChild(link);
  link.click();
  link.remove();
  // Ссылку освобождаем не сразу: браузеру нужно время, чтобы начать загрузку.
  window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
