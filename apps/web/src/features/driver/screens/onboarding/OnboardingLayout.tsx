/**
 * Каркас шагов первого входа — как регистрация в приложении такси: сверху «Назад», полоска прогресса
 * и язык; вопрос крупно, одна строка пояснения, одна мысль на экран; главная кнопка закреплена внизу,
 * в зоне большого пальца. Каждый шаг въезжает справа.
 */
import { ArrowLeft } from 'lucide-react';
import { useEffect, type ReactNode } from 'react';
import { useT } from '@/lib/i18n';
import { cn, OfflineBanner } from '@/ui';
import { DispatcherCallButton } from '../../components/DispatcherCallButton';
import { DriverHeader } from '../../components/ScreenLayout';
import { tidyNode } from '../../lib/typography';
import { ICON_BUTTON } from '../../ui';
import { OnboardingLangButton } from './OnboardingLangButton';

/** Шагов после выбора языка: телефон → код → имя → машина → геолокация. */
export const ONBOARDING_STEPS = 5;

export interface OnboardingLayoutProps {
  title: string;
  lead?: ReactNode;
  children?: ReactNode;
  /** Главная кнопка шага (и вторичная под ней) — закреплены внизу. */
  footer?: ReactNode;
  onBack?: () => void;
  /** Шаг из скольких — полоска прогресса: видно, что осталось немного. */
  step?: { current: number; total: number };
}

function Progress({ current, total }: { current: number; total: number }) {
  const t = useT();
  return (
    <div
      role="progressbar"
      aria-valuemin={1}
      aria-valuemax={total}
      aria-valuenow={current}
      aria-label={t('driver.onboarding.progress', { current: String(current), total: String(total) })}
      className="flex flex-1 gap-1 px-2"
    >
      {Array.from({ length: total }, (_, index) => (
        <span key={index} className="h-1 flex-1 overflow-hidden rounded-full bg-surface-3">
          <span
            className={cn(
              'block h-full rounded-full bg-primary transition-transform duration-500 ease-out',
              index < current ? 'translate-x-0' : '-translate-x-full',
            )}
          />
        </span>
      ))}
    </div>
  );
}

export function OnboardingLayout({ title, lead, children, footer, onBack, step }: OnboardingLayoutProps) {
  const t = useT();
  // Каждый шаг — новый экран: начинаем сверху, а не с прокрутки прошлого шага.
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [title]);
  return (
    <div className="flex min-h-dvh flex-col bg-surface">
      <DriverHeader
        start={
          onBack ? (
            <button
              type="button"
              aria-label={t('driver.common.back')}
              title={t('driver.common.back')}
              onClick={onBack}
              className={cn(ICON_BUTTON, '-ml-3')}
            >
              <ArrowLeft aria-hidden="true" />
            </button>
          ) : (
            <span aria-hidden="true" className="-ml-3 size-12 shrink-0" />
          )
        }
        raised={false}
        end={
          <>
            <OnboardingLangButton />
            <DispatcherCallButton variant="icon" />
          </>
        }
      >
        {step && (
          <div className="mx-auto flex max-w-xl px-2 pb-2">
            <Progress current={step.current} total={step.total} />
          </div>
        )}
        <OfflineBanner className="d-caption" />
      </DriverHeader>
      <main key={title} className="drv-enter-push mx-auto flex w-full max-w-xl flex-1 flex-col gap-6 px-4 pb-8 pt-4">
        <div className="flex flex-col gap-2">
          <h1 className="d-status">{tidyNode(title)}</h1>
          {lead && <div className="text-ink-muted">{tidyNode(lead)}</div>}
        </div>
        {children}
      </main>
      {footer && (
        <div className="drv-bar sticky bottom-0 z-20 border-t border-line px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
          <div className="mx-auto flex max-w-xl flex-col gap-2">{footer}</div>
        </div>
      )}
    </div>
  );
}
