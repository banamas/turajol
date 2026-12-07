import {
  ChartColumn,
  CloudOff,
  Globe,
  LayoutDashboard,
  LogOut,
  Scale,
  ScanLine,
  Server,
  ServerOff,
  SlidersHorizontal,
  type LucideIcon,
} from 'lucide-react';
import type { ReactNode } from 'react';
import { Link, NavLink } from 'react-router';
import { useOptionalAuth } from '@/lib/auth';
import { useBootstrap } from '@/lib/bootstrap';
import { useT, type TKey } from '@/lib/i18n';
import { useDemoUi, usePlantModel } from '@/lib/plantModel';
import { useClock, useConnectionStatus } from '@/lib/store';
import { Badge } from './Badge';
import { cn } from './cn';
import { IconButton } from './IconButton';
import { LangSelect, LangSwitch } from './LangSwitch';
import { LogoMark, Wordmark } from './Logo';
import { PlantClock } from './PlantClock';

interface NavItem {
  to: string;
  label: TKey;
  icon: LucideIcon;
  demoOnly?: boolean;
}

const NAV_ITEMS: readonly NavItem[] = [
  { to: '/dispatcher', label: 'common.nav.dispatcher', icon: LayoutDashboard },
  { to: '/gate', label: 'common.nav.gate', icon: ScanLine },
  { to: '/scale', label: 'common.nav.scale', icon: Scale },
  { to: '/report', label: 'common.nav.report', icon: ChartColumn },
  { to: '/demo', label: 'common.nav.demo', icon: SlidersHorizontal, demoOnly: true },
];

/** Индикатор на тёмной шапке: иконка + слово + цвет (не только цвет). */
function Indicator({
  ok,
  icon: Icon,
  label,
  title,
}: {
  ok: boolean;
  icon: LucideIcon;
  label: string;
  title: string;
}) {
  return (
    <span
      title={title}
      className={cn(
        'inline-flex h-8 items-center gap-1.5 rounded-full px-2.5 text-xs font-semibold',
        ok ? 'bg-success/20 text-[#8ff0cb]' : 'bg-danger/25 text-[#ffc2c2]',
      )}
    >
      <Icon aria-hidden="true" className="size-4" />
      <span className="hidden 2xl:inline">{label}</span>
      <span className="sr-only">{title}</span>
    </span>
  );
}

/**
 * На телефоне одна точка связи вместо двух: худшее из «сервер» и «интернет» (без сервера про интернет
 * завода не узнать), подсказка и диктор — обе фразы.
 */
function ConnectionIndicator({
  serverOnline,
  internetOnline,
}: {
  serverOnline: boolean;
  internetOnline: boolean;
}) {
  const t = useT();
  const title = [
    t(serverOnline ? 'common.topbar.serverOnline' : 'common.topbar.serverOffline'),
    t(internetOnline ? 'common.topbar.internetOnline' : 'common.topbar.internetOffline'),
  ].join(' · ');
  const icon = !serverOnline ? ServerOff : !internetOnline ? CloudOff : Server;
  return <Indicator ok={serverOnline && internetOnline} icon={icon} label="" title={title} />;
}

function initials(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? '')
    .join('');
}

export interface TopBarProps {
  /** Дополнительные кнопки справа (например, «Новая запись» у диспетчера). */
  actions?: ReactNode;
  className?: string;
}

/**
 * Шапка рабочих мест персонала: логотип и завод, разделы, живые часы завода, связь с сервером
 * и интернетом, язык, кто вошёл.
 */
export function TopBar({ actions, className }: TopBarProps) {
  const t = useT();
  const { settings, plantName } = useBootstrap();
  const auth = useOptionalAuth();
  const clock = useClock();
  const connection = useConnectionStatus();
  const serverOnline = connection === 'online';
  const internetOnline = clock?.dto.online ?? true;
  const demoMode = useDemoUi();
  // Режим показа: модель завода работает, но демо-элементов нет — цифры на экранах честно подписаны.
  const modelLabel = usePlantModel() && !demoMode;
  const user = auth?.user ?? null;

  // Ширина шапки по экранам (docs/DESIGN_*.md): 390 — телефон, 768 — планшет, 1024+ — рабочее место.
  //  < 640: знак, разделы значками, одна точка связи, язык списком;
  //  ≥ 640: + часы завода и две точки связи; ≥ 768: + «ТУРА ЖОЛ»; ≥ 1024: + завод, язык кнопками, кто вошёл;
  //  ≥ 1280: подписи разделов. Обёртки `hidden …:contents` — потому что cn не сливает классы
  //  (inline-flex внутри компонента и hidden снаружи спорили бы порядком CSS).
  return (
    <header
      data-topbar
      className={cn('on-dark sticky top-0 z-40 bg-navy text-white shadow-raised', className)}
    >
      <div className="flex h-14 items-center gap-2 px-2 sm:h-16 sm:gap-3 sm:px-3 lg:gap-5 lg:px-5">
        <Link
          to="/"
          aria-label={t('common.app.name')}
          className="flex min-w-0 shrink-0 items-center gap-3 rounded-lg"
        >
          <LogoMark size={36} />
          <span className="hidden min-w-0 flex-col leading-tight md:flex">
            <Wordmark className="text-[0.95rem]" />
            <span className="hidden max-w-[22ch] truncate text-xs text-white/65 lg:block 2xl:max-w-[34ch]">
              {t('common.topbar.subtitle', { plant: plantName() })}
            </span>
          </span>
        </Link>

        <nav
          aria-label={t('common.nav.label')}
          className="min-w-0 flex-1 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
        >
          <ul className="flex items-center gap-0.5 sm:gap-1">
            {NAV_ITEMS.filter((item) => !item.demoOnly || demoMode).map((item) => (
              <li key={item.to}>
                <NavLink
                  to={item.to}
                  aria-label={t(item.label)}
                  title={t(item.label)}
                  className={({ isActive }) =>
                    cn(
                      'inline-flex h-10 items-center gap-1.5 whitespace-nowrap rounded-lg px-2 text-sm font-semibold transition-colors sm:px-2.5',
                      isActive
                        ? 'bg-white/15 text-white shadow-[inset_0_-3px_0_var(--color-amber)]'
                        : 'text-white/70 hover:bg-white/10 hover:text-white',
                    )
                  }
                >
                  <item.icon aria-hidden="true" className="size-4.5 shrink-0" />
                  <span className="hidden xl:inline">{t(item.label)}</span>
                </NavLink>
              </li>
            ))}
          </ul>
        </nav>

        <div className="flex shrink-0 items-center gap-1.5 sm:gap-2 lg:gap-3">
          <span className="contents sm:hidden">
            <ConnectionIndicator serverOnline={serverOnline} internetOnline={internetOnline} />
          </span>
          <span className="hidden sm:contents">
            <Indicator
              ok={serverOnline}
              icon={serverOnline ? Server : ServerOff}
              label={t('common.topbar.server')}
              title={t(serverOnline ? 'common.topbar.serverOnline' : 'common.topbar.serverOffline')}
            />
            <Indicator
              ok={internetOnline}
              icon={internetOnline ? Globe : CloudOff}
              label={t('common.topbar.internet')}
              title={t(internetOnline ? 'common.topbar.internetOnline' : 'common.topbar.internetOffline')}
            />
          </span>
          <span className="hidden sm:contents">
            <PlantClock />
          </span>
          {modelLabel && (
            <span className="hidden md:contents">
              <Badge tone="neutral" title={t('common.topbar.plantModelHint')}>
                {t('common.topbar.plantModel')}
              </Badge>
            </span>
          )}
          <span className="contents lg:hidden">
            <LangSelect tone="onDark" />
          </span>
          <span className="hidden lg:contents">
            <LangSwitch tone="onDark" size="sm" />
          </span>
          {actions}
          {user && (
            <span
              className="hidden items-center gap-2 lg:flex"
              title={`${user.name} · ${t(`common.roles.${user.role}`)}`}
            >
              <span
                aria-hidden="true"
                className="grid size-8 place-items-center rounded-full bg-amber text-xs font-extrabold text-navy"
              >
                {initials(user.name)}
              </span>
              <span className="hidden max-w-[16ch] truncate text-sm font-medium 2xl:inline">{user.name}</span>
            </span>
          )}
          {auth?.token && !demoMode && (
            <IconButton
              variant="onDark"
              size="sm"
              icon={<LogOut />}
              label={t('common.actions.signOut')}
              onClick={auth.signOut}
            />
          )}
        </div>
      </div>
    </header>
  );
}
