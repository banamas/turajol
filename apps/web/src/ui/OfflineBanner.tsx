import { WifiOff } from 'lucide-react';
import { useT } from '@/lib/i18n';
import { useBrowserOnline, useConnectionStatus } from '@/lib/store';
import { cn } from './cn';
import { DataAge } from './DataAge';
import { Spinner } from './Spinner';
import { useDelayedFlag } from './useDelayedFlag';

/** Сколько ждать, прежде чем показать баннер: переподключение за секунду-две — не повод для тревоги. */
const SHOW_AFTER_MS = 3_000;

export interface OfflineBannerProps {
  /** Дополнительная фраза для своей аудитории, например водителю: «Ваше место в очереди сохранено». */
  hint?: string;
  className?: string;
}

/**
 * Полоса «нет связи»: что случилось, насколько старые данные на экране и что связь восстановится сама.
 * Пустая, пока всё в порядке.
 */
export function OfflineBanner({ hint, className }: OfflineBannerProps) {
  const t = useT();
  const status = useConnectionStatus();
  const browserOnline = useBrowserOnline();
  const problem = !browserOnline ? 'device' : status === 'reconnecting' ? 'server' : null;
  const visible = useDelayedFlag(problem !== null, SHOW_AFTER_MS);
  if (!visible || problem === null) return null;

  return (
    <div
      role="status"
      className={cn(
        'flex flex-wrap items-center gap-x-4 gap-y-1 border-b border-warning/40 bg-warning-soft px-4 py-2.5 text-warning-ink',
        className,
      )}
    >
      <span className="inline-flex items-center gap-2 font-semibold">
        <WifiOff aria-hidden="true" className="size-5 shrink-0" />
        {t(problem === 'device' ? 'common.offline.deviceTitle' : 'common.offline.title')}
      </span>
      <DataAge className="text-sm" />
      <span className="text-sm">{hint ?? t('common.offline.body')}</span>
      <span className="ml-auto inline-flex items-center gap-2 text-sm">
        <Spinner size="sm" />
        {t('common.offline.reconnecting')}
      </span>
    </div>
  );
}
