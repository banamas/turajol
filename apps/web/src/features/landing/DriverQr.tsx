import { Copy } from 'lucide-react';
import { QRCodeSVG } from 'qrcode.react';
import { useId, useMemo, useState } from 'react';
import { useBootstrap } from '@/lib/bootstrap';
import { useT } from '@/lib/i18n';
import { toast } from '@/lib/toast';

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]']);

function trimTrailingSlash(url: string): string {
  return url.replace(/\/+$/, '');
}

/**
 * Адреса, по которым телефон жюри откроет приложение водителя.
 * Если страницу уже открыли по адресу локальной сети — он и есть лучший (точно доступен с Wi-Fi).
 * Иначе — адреса, которые сервер нашёл у себя (lanUrls), и в крайнем случае — текущий.
 */
export function driverUrlCandidates(
  lanUrls: readonly string[],
  location: Pick<Location, 'origin' | 'hostname'>,
): string[] {
  const bases = [
    ...(LOCAL_HOSTS.has(location.hostname) ? [] : [location.origin]),
    ...lanUrls,
    location.origin,
  ];
  return [...new Set(bases.map(trimTrailingSlash))].map((base) => `${base}/driver`);
}

function hostLabel(url: string): string {
  try {
    return new URL(url).host;
  } catch {
    return url;
  }
}

/**
 * Большой QR-код «станьте водителем» — жюри сканирует его с проектора.
 * Карточка всегда белая (в любой теме): QR читается только как тёмное на светлом,
 * поэтому цвета внутри заданы явно, а не токенами темы.
 */
export function DriverQr() {
  const t = useT();
  const { lanUrls } = useBootstrap();
  const selectId = useId();
  const candidates = useMemo(() => driverUrlCandidates(lanUrls, window.location), [lanUrls]);
  const [selected, setSelected] = useState(0);
  const url = candidates[selected] ?? candidates[0] ?? `${window.location.origin}/driver`;

  const copy = () => {
    void navigator.clipboard
      ?.writeText(url)
      .then(() => toast.success(t('common.actions.copied')))
      .catch(() => undefined);
  };

  return (
    <figure className="mx-auto flex w-full max-w-sm flex-col items-center gap-4 rounded-3xl bg-white p-6 text-navy shadow-phone ring-4 ring-amber sm:p-7">
      <QRCodeSVG
        value={url}
        size={320}
        level="Q"
        marginSize={1}
        bgColor="#FFFFFF"
        fgColor="#0B1B2E"
        title={t('landing.qr.alt', { url })}
        imageSettings={{ src: '/brand/mark-128.png', height: 60, width: 60, excavate: true }}
        className="aspect-square h-auto w-full max-w-[20rem]"
      />
      <figcaption className="flex w-full flex-col items-center gap-2 text-center">
        <span className="font-display text-xl font-extrabold leading-tight text-balance sm:text-2xl">
          {t('landing.qr.title')}
        </span>
        <span className="text-sm text-[#44546A]">{t('landing.qr.hint')}</span>
        <span className="mt-1 flex w-full items-center justify-center gap-1 rounded-xl bg-[#EAF0F6] py-1 pl-3 pr-1">
          <code className="min-w-0 break-all font-mono text-sm font-semibold">{url}</code>
          <button
            type="button"
            onClick={copy}
            aria-label={t('common.actions.copy')}
            title={t('common.actions.copy')}
            className="grid size-9 shrink-0 place-items-center rounded-lg text-navy hover:bg-white"
          >
            <Copy aria-hidden="true" className="size-4" />
          </button>
        </span>
        {candidates.length > 1 && (
          <label
            htmlFor={selectId}
            className="flex w-full items-center justify-center gap-2 text-xs text-[#44546A]"
          >
            {t('landing.qr.address')}
            <select
              id={selectId}
              value={selected}
              onChange={(event) => setSelected(Number(event.target.value))}
              className="rounded-lg border border-[#B4C2D3] bg-white px-2 py-1 font-mono text-xs text-navy"
            >
              {candidates.map((candidate, index) => (
                <option key={candidate} value={index}>
                  {hostLabel(candidate)}
                </option>
              ))}
            </select>
          </label>
        )}
      </figcaption>
    </figure>
  );
}
