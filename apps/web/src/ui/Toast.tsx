import { CircleCheck, Info, OctagonAlert, TriangleAlert, X, type LucideIcon } from 'lucide-react';
import { useEffect, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { useT } from '@/lib/i18n';
import { toast, useToastItems, type ToastItem, type ToastTone } from '@/lib/toast';
import { cn } from './cn';
import { TONE_FILL, type Tone } from './tone';

export { toast, useToast, type ToastApi, type ToastInput } from '@/lib/toast';

const TONE: Readonly<Record<ToastTone, { tone: Tone; icon: LucideIcon }>> = {
  info: { tone: 'info', icon: Info },
  success: { tone: 'success', icon: CircleCheck },
  warning: { tone: 'warning', icon: TriangleAlert },
  danger: { tone: 'danger', icon: OctagonAlert },
};

function ToastCard({ item }: { item: ToastItem }) {
  const t = useT();
  const { tone, icon: Icon } = TONE[item.tone];

  useEffect(() => {
    if (!Number.isFinite(item.duration)) return;
    const timer = window.setTimeout(() => toast.dismiss(item.id), item.duration);
    return () => window.clearTimeout(timer);
  }, [item.id, item.duration]);

  return (
    <div
      role={item.tone === 'danger' ? 'alert' : undefined}
      className="pointer-events-auto flex w-full items-start gap-3 overflow-hidden rounded-2xl border border-line bg-surface p-4 text-ink shadow-raised motion-safe:animate-slide-up"
    >
      <span aria-hidden="true" className={cn('mt-0.5 grid size-8 shrink-0 place-items-center rounded-full text-white', TONE_FILL[tone])}>
        <Icon className="size-4.5" />
      </span>
      <div className="min-w-0 flex-1">
        <p className="font-semibold leading-snug">{item.title}</p>
        {item.description && <p className="mt-0.5 text-sm text-ink-muted">{item.description}</p>}
        {item.action && (
          <button
            type="button"
            onClick={() => {
              item.action?.onClick();
              toast.dismiss(item.id);
            }}
            className="mt-2 text-sm font-bold text-primary-ink underline-offset-2 hover:underline"
          >
            {item.action.label}
          </button>
        )}
      </div>
      <button
        type="button"
        aria-label={t('common.toast.dismiss')}
        title={t('common.toast.dismiss')}
        onClick={() => toast.dismiss(item.id)}
        className="-m-1 grid size-8 shrink-0 place-items-center rounded-lg text-ink-subtle hover:bg-surface-2 hover:text-ink"
      >
        <X aria-hidden="true" className="size-4" />
      </button>
    </div>
  );
}

function ToastViewport() {
  const t = useT();
  const items = useToastItems();
  return createPortal(
    <section
      data-toast-region
      aria-label={t('common.toast.region')}
      aria-live="polite"
      className={cn(
        'pointer-events-none fixed inset-x-0 top-0 z-[60] flex flex-col items-center gap-2 px-3 pt-[max(0.75rem,env(safe-area-inset-top))]',
        'sm:inset-x-auto sm:bottom-0 sm:right-0 sm:top-auto sm:w-[26rem] sm:items-end sm:p-5',
      )}
    >
      {items.map((item) => (
        <ToastCard key={item.id} item={item} />
      ))}
    </section>,
    document.body,
  );
}

/**
 * Показывает всплывающие уведомления. Вызывать их можно отовсюду: toast.success('…'),
 * в компонентах — const toast = useToast(). На телефоне — сверху (не закрывают кнопки
 * в зоне большого пальца), на широком экране — справа снизу.
 */
export function ToastProvider({ children }: { children: ReactNode }) {
  return (
    <>
      {children}
      <ToastViewport />
    </>
  );
}
