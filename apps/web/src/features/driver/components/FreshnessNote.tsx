import { useLive, useBrowserOnline, useConnectionStatus } from '@/lib/store';
import { DataAge, useDelayedFlag } from '@/ui';

/** Пока связь восстанавливается за секунду-две — не пугаем водителя пометкой о старых данных. */
const SHOW_AFTER_MS = 3_000;

/**
 * «данные на 10:42» под рейсом, когда на экране не живые данные: нет сети, поток событий оборвался
 * или ответ пришёл из офлайн-копии. at — когда данные рейса были получены (реальное время).
 */
export function FreshnessNote({ at }: { at: number }) {
  const browserOnline = useBrowserOnline();
  const stream = useConnectionStatus();
  const cachedAt = useLive((state) => state.cachedDataAt);
  const stale = useDelayedFlag(!browserOnline || stream !== 'online' || cachedAt !== null, SHOW_AFTER_MS);
  if (!stale || at === 0) return null;
  return <DataAge at={cachedAt ?? at} className="d-caption self-start px-1 font-medium text-warning-ink" />;
}
