import { OctagonAlert } from 'lucide-react';
import type { ReactNode } from 'react';
import { useT } from '@/lib/i18n';
import { cn } from './cn';
import { BrandLockup } from './Logo';
import { Spinner } from './Spinner';

export interface SplashProps {
  /** loading — подключаемся/входим; error — не получилось (нужен action). */
  state?: 'loading' | 'error';
  title?: string;
  message?: string;
  action?: ReactNode;
  /**
   * brand — тёмно-синяя (персонал, как иконка PWA); light — светлая, для приложения водителя:
   * оно светлое с первого кадра, и тёмная вспышка между двумя светлыми экранами режет глаз.
   */
  tone?: 'brand' | 'light';
}

/**
 * Полноэкранная заставка в фирменных цветах (тот же тёмно-синий, что у иконки PWA при запуске):
 * первая загрузка, автоматический вход, недоступный сервер. У водителя — светлая (tone="light").
 */
export function Splash({ state = 'loading', title, message, action, tone = 'brand' }: SplashProps) {
  const t = useT();
  const light = tone === 'light';
  return (
    <div
      className={cn(
        'grid min-h-dvh place-items-center px-6 py-10 pt-safe pb-safe',
        light ? 'bg-bg text-ink' : 'on-dark bg-navy text-white',
      )}
    >
      <div className="flex max-w-md flex-col items-center gap-5 text-center">
        <BrandLockup markSize={64} wordmarkClassName="text-[1.7rem]" className="max-w-[22rem]" />
        {state === 'loading' ? (
          <Spinner size="lg" className={light ? 'text-primary' : 'text-amber'} label={message ?? t('common.state.loading')} />
        ) : (
          <OctagonAlert aria-hidden="true" className={cn('size-12', light ? 'text-danger' : 'text-amber')} />
        )}
        <div role={state === 'error' ? 'alert' : undefined} className="space-y-2">
          {title && <h1 className="text-xl font-bold">{title}</h1>}
          {message && <p className={light ? 'text-ink-muted' : 'text-white/75'}>{message}</p>}
        </div>
        {action}
      </div>
    </div>
  );
}
