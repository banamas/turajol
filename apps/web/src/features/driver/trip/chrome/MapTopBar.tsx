/**
 * Над картой — только главное: плашка статуса и две круглые кнопки справа — «Диспетчер» (звонок)
 * и «Моё место» (вернуть камеру к машине). Под ними — короткие пометки о связи и неотправленных
 * нажатиях: водитель видит, что данные не живые, но место в очереди за ним.
 */
import { CloudUpload, LocateFixed, PhoneCall, WifiOff } from 'lucide-react';
import { useLayoutEffect, useRef, type ReactNode } from 'react';
import { useT } from '@/lib/i18n';
import { useBrowserOnline, useConnectionStatus } from '@/lib/store';
import { cn, DataAge, useDelayedFlag } from '@/ui';
import { useDispatcherHref } from '../../components/DispatcherCallButton';
import { useOutbox } from '../../storage/outbox';
import { useTripMap } from '../TripMapLayout';

/** Круглая кнопка 48 px над картой. */
const ROUND = 'drv-float drv-press grid size-12 shrink-0 place-items-center rounded-full text-ink [&_svg]:size-6';

/** Пока связь восстанавливается за секунду-две — не пугаем водителя. */
const OFFLINE_AFTER_MS = 3_000;
/** Сколько свободного места оставить под плашкой (шторка не подходит вплотную), px. */
const GAP_BELOW_PX = 8;

function ConnectionChip() {
  const t = useT();
  const online = useBrowserOnline();
  const stream = useConnectionStatus();
  const problem = !online || stream === 'reconnecting';
  const visible = useDelayedFlag(problem, OFFLINE_AFTER_MS);
  if (!visible || !problem) return null;
  return (
    <p role="status" className="drv-float d-caption inline-flex items-center gap-2 rounded-full px-3 py-1.5 font-semibold text-warning-ink">
      <WifiOff aria-hidden="true" className="size-4 shrink-0" />
      {t('driver.map.offline')}
      <DataAge className="font-medium text-ink-muted" />
    </p>
  );
}

function OutboxChip() {
  const t = useT();
  const pending = useOutbox().length;
  if (pending === 0) return null;
  return (
    <p role="status" className="drv-float d-caption inline-flex items-center gap-2 rounded-full px-3 py-1.5 font-semibold text-primary-ink">
      <CloudUpload aria-hidden="true" className="size-4 shrink-0" />
      {t('driver.outbox.pending', { count: pending })}
    </p>
  );
}

export function MapTopBar({ pill, hidden = false }: { pill: ReactNode; /** Поверх свой экран (режим вождения). */ hidden?: boolean }) {
  const t = useT();
  const { recenter, following, setTopReserve, active } = useTripMap();
  // Вкладка «Рейс» скрыта (другой раздел) — уведомления оболочки не должны вставать под невидимую плашку.
  const anchorsToasts = active && !hidden;
  const dispatcherHref = useDispatcherHref();
  const rowRef = useRef<HTMLDivElement>(null);

  // Шторка не заходит на плашку и кнопки: меряем низ верхней полосы (с отступом сверху и safe-area).
  useLayoutEffect(() => {
    const row = rowRef.current;
    if (!row) return;
    const update = () => setTopReserve(Math.round(row.getBoundingClientRect().bottom - (row.offsetParent?.getBoundingClientRect().top ?? 0)) + GAP_BELOW_PX);
    update();
    const observer = new ResizeObserver(update);
    observer.observe(row);
    return () => observer.disconnect();
  }, [setTopReserve]);

  return (
    // data-driver-top: всплывающие уведомления оболочки встают под плашку статуса, а не на неё.
    <div
      ref={rowRef}
      data-driver-top={anchorsToasts ? '' : undefined}
      aria-hidden={hidden || undefined}
      className={cn('pointer-events-none absolute inset-x-0 top-0 z-20 flex items-start gap-2 px-3 pt-[max(0.75rem,env(safe-area-inset-top))]', hidden && 'invisible')}
    >
      <div className="flex min-w-0 flex-1 flex-col items-start gap-2">
        <div className="pointer-events-auto w-full min-w-0">{pill}</div>
        <div className="pointer-events-auto flex flex-wrap gap-2 empty:hidden">
          <ConnectionChip />
          <OutboxChip />
        </div>
      </div>
      {/* Кнопки столбиком справа: плашке статуса остаётся почти вся ширина экрана. */}
      <div className="pointer-events-auto flex shrink-0 flex-col gap-2">
        <a href={dispatcherHref} aria-label={t('driver.common.callDispatcher')} title={t('driver.common.callDispatcher')} className={cn(ROUND, 'text-success-ink')}>
          <PhoneCall aria-hidden="true" />
        </a>
        <button
          type="button"
          onClick={recenter}
          aria-label={t('driver.map.myPlace')}
          title={t('driver.map.myPlace')}
          aria-pressed={following}
          className={cn(ROUND, following ? 'text-primary-ink' : 'text-ink')}
        >
          <LocateFixed aria-hidden="true" />
        </button>
      </div>
    </div>
  );
}
