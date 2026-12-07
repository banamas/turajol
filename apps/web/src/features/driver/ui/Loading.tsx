import { LogoMark } from '@/ui';
import { DSkeleton } from './Skeleton';

/**
 * Запуск приложения — как экран-заставка нативного приложения: знак на фоне приложения, без надписи
 * «Загрузка…» (подпись — только для диктора).
 */
export function DriverLoading({ label }: { label: string }) {
  return (
    <div role="status" aria-live="polite" className="drv-enter-fade grid min-h-dvh place-items-center bg-bg px-6">
      <span className="sr-only">{label}</span>
      <LogoMark size={64} className="rounded-[14px] shadow-[var(--d-shadow-card)]" />
    </div>
  );
}

/** Заглушка экрана-списка: заголовок и несколько строк — пока данные не пришли. */
export function ListSkeleton({ rows = 3, className }: { rows?: number; className?: string }) {
  return (
    <div aria-hidden="true" className={className}>
      <div className="flex flex-col divide-y divide-line overflow-hidden rounded-xl border border-line bg-surface">
        {Array.from({ length: rows }, (_, index) => (
          <div key={index} className="flex items-center gap-3 px-4 py-3.5">
            <DSkeleton className="size-10 rounded-full" />
            <div className="flex flex-1 flex-col gap-2">
              <DSkeleton className="h-4 w-2/3 rounded-md" />
              <DSkeleton className="h-3 w-1/3 rounded-md" />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
