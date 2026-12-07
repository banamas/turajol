/**
 * Экран для жюри (/split), рассчитан на проектор 1920×1080: слева — телефон водителя (живое приложение
 * /driver в корпусе телефона) и QR для записи, справа — рабочее место персонала: диспетчер, КПП, весовая
 * или отчёт. Окна — настоящие страницы в iframe (?kiosk без шапки), а не скриншоты.
 *
 * Активно только одно окно персонала — так проще смотреть; соединений это не экономит: все вкладки
 * и iframe и так делят один поток SSE (lib/realtime).
 *
 * На ноутбуке 1366×768 окно персонала уже ~900 px — диспетчер потерял бы раскладку в три колонки
 * (она с 1280 px), и схема завода ушла бы под край. Поэтому окно рисуется с логической шириной
 * не меньше STAFF_MIN_WIDTH и уменьшается целиком, как на проекторе.
 */
import {
  ChartColumn,
  LayoutDashboard,
  Maximize,
  Minimize,
  Scale,
  ScanLine,
  type LucideIcon,
} from 'lucide-react';
import { QRCodeSVG } from 'qrcode.react';
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react';
import { useSearchParams } from 'react-router';
import { useBootstrap } from '@/lib/bootstrap';
import { useT, type TKey } from '@/lib/i18n';
import { IconButton, LogoMark, PhoneFrame, PlantClock, Segmented, Wordmark } from '@/ui';
import { driverAppUrl } from '../demo/driverUrl';
import { scaledFrameStyle, STAFF_MIN_WIDTH, type Size } from './scaledFrame';

const VIEWS = ['dispatcher', 'gate', 'scale', 'report'] as const;
type StaffView = (typeof VIEWS)[number];

const VIEW_META: Readonly<Record<StaffView, { path: string; label: TKey; icon: LucideIcon }>> = {
  dispatcher: { path: '/dispatcher', label: 'demo.split.views.dispatcher', icon: LayoutDashboard },
  gate: { path: '/gate', label: 'demo.split.views.gate', icon: ScanLine },
  scale: { path: '/scale', label: 'demo.split.views.scale', icon: Scale },
  report: { path: '/report', label: 'demo.split.views.report', icon: ChartColumn },
};

/** Размер элемента в CSS-пикселях; null — ещё не измерен. */
function useElementSize(ref: RefObject<HTMLElement | null>): Size | null {
  const [size, setSize] = useState<Size | null>(null);
  useLayoutEffect(() => {
    const element = ref.current;
    if (!element) return;
    const update = () => {
      const { width, height } = element.getBoundingClientRect();
      if (width > 0 && height > 0) {
        setSize((old) => (old && old.width === width && old.height === height ? old : { width, height }));
      }
    };
    update();
    const observer = new ResizeObserver(update);
    observer.observe(element);
    return () => observer.disconnect();
  }, [ref]);
  return size;
}

function isStaffView(value: string | null): value is StaffView {
  return (VIEWS as readonly string[]).includes(value ?? '');
}

function useFullscreen(): { active: boolean; toggle: () => void } {
  const [active, setActive] = useState(() => document.fullscreenElement !== null);
  useEffect(() => {
    const update = () => setActive(document.fullscreenElement !== null);
    document.addEventListener('fullscreenchange', update);
    return () => document.removeEventListener('fullscreenchange', update);
  }, []);
  const toggle = useCallback(() => {
    const request = document.fullscreenElement
      ? document.exitFullscreen()
      : document.documentElement.requestFullscreen();
    request.catch((error: unknown) => console.warn('[split] полноэкранный режим недоступен', error));
  }, []);
  return { active, toggle };
}

function useStaffView(): [StaffView, (view: StaffView) => void] {
  const [params, setParams] = useSearchParams();
  const raw = params.get('view');
  const view: StaffView = isStaffView(raw) ? raw : 'dispatcher';
  const setView = useCallback(
    (next: StaffView) =>
      setParams(
        (current) => {
          const updated = new URLSearchParams(current);
          updated.set('view', next);
          return updated;
        },
        { replace: true },
      ),
    [setParams],
  );
  return [view, setView];
}

export function SplitScreen() {
  const t = useT();
  const { lanUrls } = useBootstrap();
  const [view, setView] = useStaffView();
  const fullscreen = useFullscreen();
  const driverUrl = driverAppUrl(lanUrls, window.location);
  const staffRef = useRef<HTMLElement>(null);
  const staffSize = useElementSize(staffRef);

  return (
    <div className="flex h-dvh flex-col overflow-hidden bg-navy-950">
      <header className="on-dark flex h-16 shrink-0 items-center gap-4 bg-navy px-5 text-white">
        <LogoMark size={36} />
        <Wordmark className="hidden text-xl lg:inline-flex" />
        <span className="hidden text-white/60 xl:inline">{t('demo.split.title')}</span>
        <PlantClock size="lg" className="ml-auto" />
        <Segmented
          tone="onDark"
          label={t('demo.split.viewLabel')}
          value={view}
          onChange={setView}
          options={VIEWS.map((value) => {
            const Icon = VIEW_META[value].icon;
            return { value, label: t(VIEW_META[value].label), icon: <Icon aria-hidden="true" /> };
          })}
        />
        <IconButton
          variant="onDark"
          icon={fullscreen.active ? <Minimize aria-hidden="true" /> : <Maximize aria-hidden="true" />}
          label={fullscreen.active ? t('demo.split.exitFullscreen') : t('demo.split.fullscreen')}
          onClick={fullscreen.toggle}
        />
      </header>

      <div className="flex min-h-0 flex-1 gap-4 p-4">
        <aside
          className="flex w-[22rem] shrink-0 flex-col gap-3 2xl:w-[26rem]"
          aria-label={t('demo.split.driverPhone')}
        >
          <p className="text-center text-sm font-bold uppercase tracking-wide text-white/70">
            {t('demo.split.driverPhone')}
          </p>
          <div className="min-h-0 flex-1">
            <PhoneFrame scale="fit" label={t('demo.split.driverPhone')}>
              <iframe
                src="/driver"
                title={t('demo.split.driverFrame')}
                allow="geolocation"
                className="size-full border-0 bg-bg"
              />
            </PhoneFrame>
          </div>
          <figure className="flex shrink-0 items-center gap-3 rounded-2xl bg-white p-3 text-navy">
            <QRCodeSVG
              value={driverUrl}
              size={104}
              level="M"
              marginSize={1}
              bgColor="#FFFFFF"
              fgColor="#0B1B2E"
              title={t('demo.split.scan')}
            />
            <figcaption className="flex min-w-0 flex-col gap-1">
              <span className="font-display text-lg font-extrabold leading-tight">
                {t('demo.split.scan')}
              </span>
              <span className="break-all font-mono text-xs text-[#44546A]">{driverUrl}</span>
            </figcaption>
          </figure>
        </aside>

        <section
          ref={staffRef}
          aria-label={t(VIEW_META[view].label)}
          className="min-w-0 flex-1 overflow-hidden rounded-2xl bg-bg shadow-raised"
        >
          <iframe
            key={view}
            src={`${VIEW_META[view].path}?kiosk`}
            title={t('demo.split.staffFrame', { view: t(VIEW_META[view].label) })}
            allow="camera; fullscreen"
            className="block size-full border-0"
            style={staffSize ? scaledFrameStyle(staffSize, STAFF_MIN_WIDTH) : undefined}
          />
        </section>
      </div>
    </div>
  );
}
