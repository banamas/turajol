/**
 * «Позвонить диспетчеру» — живой человек на любом экране: на случай, которого не предусмотрела
 * система, и для тех, кому проще сказать голосом. Обычная ссылка tel: — работает и без интернета.
 */
import { PhoneCall } from 'lucide-react';
import { useBootstrap } from '@/lib/bootstrap';
import { useT } from '@/lib/i18n';
import { cn } from '@/ui';
import { dButtonClasses, ICON_BUTTON } from '../ui';

export interface DispatcherCallButtonProps {
  /**
   * icon — круглая кнопка в шапке (подпись — для диктора и во всплывающей подсказке);
   * compact — в шапке с подписью «Диспетчер»; block — вторичная кнопка во всю ширину.
   */
  variant?: 'icon' | 'compact' | 'block';
  className?: string;
}

export function useDispatcherHref(): string {
  const { settings } = useBootstrap();
  return `tel:${settings.dispatcherPhone.replace(/[^\d+]/g, '')}`;
}

export function DispatcherCallButton({ variant = 'block', className }: DispatcherCallButtonProps) {
  const t = useT();
  const href = useDispatcherHref();
  const fullLabel = t('driver.common.callDispatcher');

  if (variant === 'icon') {
    return (
      <a href={href} aria-label={fullLabel} title={fullLabel} className={cn(ICON_BUTTON, '-mr-2 text-success-ink', className)}>
        <PhoneCall aria-hidden="true" />
      </a>
    );
  }

  if (variant === 'compact') {
    // Видимая высота 40 px, область касания — 48 px (невидимые поля сверху и снизу).
    return (
      <a
        href={href}
        aria-label={fullLabel}
        title={fullLabel}
        className={cn(
          'drv-tap relative inline-flex h-10 shrink-0 items-center gap-2 rounded-full border border-line-strong bg-surface pl-2.5 pr-3',
          'd-caption font-semibold text-ink hover:bg-surface-2 active:bg-surface-3',
          "before:absolute before:inset-x-0 before:-inset-y-1 before:content-['']",
          className,
        )}
      >
        <PhoneCall aria-hidden="true" className="size-5 text-success-ink" />
        {t('driver.common.dispatcherShort')}
      </a>
    );
  }

  return (
    <a href={href} className={dButtonClasses({ variant: 'secondary', size: 'regular', block: true, className })}>
      <PhoneCall aria-hidden="true" className="text-success-ink" />
      {fullLabel}
    </a>
  );
}
