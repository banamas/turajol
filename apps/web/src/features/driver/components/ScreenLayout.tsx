/**
 * Каркас экрана водителя — как экран нативного приложения:
 *   шапка 56 px с размытием (прилипает): «Назад» или пусто, заголовок (у разделов появляется, когда
 *   крупный заголовок уехал под шапку), справа — «Диспетчер» (уведомления — в «Профиле», число
 *   непрочитанного — на его вкладке, в одном месте);
 *   полосы «нет связи» и «ждёт отправки» — под шапкой;
 *   содержимое; внизу закреплено главное действие (над нижним меню разделов, если оно есть).
 * Разделы (kind="tab") — с крупным заголовком; вложенные экраны (kind="sub") въезжают справа.
 * «Диспетчер» есть на каждом экране — это обещание водителю (drivers-ux, п. 32).
 */
import { ArrowLeft } from 'lucide-react';
import { useEffect, useRef, useState, type ReactNode, type RefObject } from 'react';
import { useLocation, useNavigate } from 'react-router';
import { useT } from '@/lib/i18n';
import { cn, OfflineBanner } from '@/ui';
import { tidy } from '../lib/typography';
import { driverPaths } from '../routes';
import { ICON_BUTTON } from '../ui';
import { DispatcherCallButton } from './DispatcherCallButton';
import { OutboxIndicator } from './OutboxIndicator';

export interface ScreenLayoutProps {
  title: string;
  children: ReactNode;
  /** Раздел (крупный заголовок, меню разделов внизу) или вложенный экран (стрелка «Назад»). */
  kind?: 'tab' | 'sub';
  /** Куда ведёт «Назад», если истории переходов нет (открыли по ссылке). */
  backTo?: string;
  /** Главное действие экрана — закреплено внизу, в зоне большого пальца. */
  footer?: ReactNode;
  /** Заголовок только для диктора — когда экран сам показывает главное крупно (статус рейса, билет). */
  titleHidden?: boolean;
  /** Строка над заголовком (прогресс записи). */
  above?: ReactNode;
  /** loose — разделы настроек (профиль): больше воздуха между группами. */
  spacing?: 'normal' | 'loose';
  /** Крупный заголовок в начале содержимого; по умолчанию — у разделов. У шагов записи — вопрос крупно. */
  largeTitle?: boolean;
}

function BackButton({ fallback }: { fallback: string }) {
  const t = useT();
  const navigate = useNavigate();
  const location = useLocation();
  // 'default' — экран открыт первым (по ссылке): «назад» в истории увёл бы из приложения.
  const goBack = () => (location.key === 'default' ? navigate(fallback, { replace: true }) : navigate(-1));
  return (
    <button
      type="button"
      aria-label={t('driver.common.back')}
      title={t('driver.common.back')}
      onClick={goBack}
      className={cn(ICON_BUTTON, '-ml-3')}
    >
      <ArrowLeft aria-hidden="true" />
    </button>
  );
}

/** Элемент уехал под шапку (прокрутили) — тогда заголовок появляется в шапке, а под ней — линия. */
function useScrolledPast(ref: RefObject<HTMLElement | null>, enabled: boolean): boolean {
  const [past, setPast] = useState(false);
  useEffect(() => {
    const element = ref.current;
    if (!enabled || !element) return;
    const observer = new IntersectionObserver(([entry]) => setPast(entry ? !entry.isIntersecting : false), {
      // Верх области — под шапкой (56 px и немного запаса): заголовок «уехал», когда скрылся под ней.
      rootMargin: '-64px 0px 0px 0px',
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, [ref, enabled]);
  return past;
}

export interface DriverHeaderProps {
  start?: ReactNode;
  end: ReactNode;
  /** Заголовок в шапке (компактный, 17 semibold). */
  title?: ReactNode;
  /** Показать заголовок и линию под шапкой (содержимое прокручено или крупного заголовка нет). */
  raised?: boolean;
  /** Полосы под шапкой («нет связи», «ждёт отправки», прогресс) — прилипают вместе с ней. */
  children?: ReactNode;
}

export function DriverHeader({ start, end, title, raised = true, children }: DriverHeaderProps) {
  return (
    <header
      data-driver-top
      className={cn(
        'drv-bar sticky top-0 z-30 border-b pt-[env(safe-area-inset-top)] transition-[border-color] duration-200',
        raised ? 'border-line' : 'border-transparent',
      )}
    >
      <div className="mx-auto flex h-14 max-w-xl items-center gap-1 px-4">
        {start}
        <div
          aria-hidden={!raised || undefined}
          className={cn(
            'min-w-0 flex-1 truncate px-1 text-[1.0625rem] font-semibold leading-6 transition-opacity duration-200',
            raised ? 'opacity-100' : 'opacity-0',
          )}
        >
          {title}
        </div>
        {end}
      </div>
      {children}
    </header>
  );
}

export function ScreenLayout({
  title,
  children,
  kind = 'tab',
  backTo = driverPaths.home,
  footer,
  titleHidden = false,
  above,
  spacing = 'normal',
  largeTitle = kind === 'tab',
}: ScreenLayoutProps) {
  const t = useT();
  const titleRef = useRef<HTMLHeadingElement>(null);
  const tab = kind === 'tab';
  const showLarge = largeTitle && !titleHidden;
  const scrolled = useScrolledPast(titleRef, showLarge);
  // В шапке заголовок: без крупного — всегда, с крупным — когда он уехал вверх под шапку.
  const raised = showLarge ? scrolled : true;

  return (
    <div className={cn('flex min-h-dvh flex-col', tab ? 'drv-enter-fade' : 'drv-enter-push')}>
      <DriverHeader
        start={tab ? undefined : <BackButton fallback={backTo} />}
        title={titleHidden ? undefined : tidy(title)}
        raised={raised}
        end={<DispatcherCallButton variant="icon" />}
      >
        <OfflineBanner hint={t('driver.offline.hint')} className="d-caption" />
        <OutboxIndicator />
      </DriverHeader>
      <main
        className={cn('mx-auto flex w-full max-w-xl flex-1 flex-col px-4 pt-2', spacing === 'loose' ? 'gap-6' : 'gap-4')}
        style={{ paddingBottom: tab && !footer ? 'calc(var(--driver-tabbar-h) + 1.5rem)' : '1.5rem' }}
      >
        {above}
        <h1 ref={titleRef} className={showLarge ? (tab ? 'd-large-title pt-1' : 'd-title pt-1') : 'sr-only'}>
          {tidy(title)}
        </h1>
        {children}
      </main>
      {footer && (
        <div className="drv-bar sticky z-30 border-t border-line" style={{ bottom: tab ? 'var(--driver-tabbar-h)' : 0 }}>
          <div
            className="mx-auto flex max-w-xl flex-col gap-2 px-4 pt-3"
            style={{ paddingBottom: tab ? '0.75rem' : 'max(0.75rem, env(safe-area-inset-bottom))' }}
          >
            {footer}
          </div>
        </div>
      )}
      {tab && footer && <div aria-hidden="true" style={{ height: 'var(--driver-tabbar-h)' }} />}
    </div>
  );
}
