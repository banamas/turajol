/**
 * Нижнее меню разделов, как в нативных приложениях водителей: «Рейс» (карта), «Записи», «Профиль».
 * Иконка и подпись; активный раздел — цветом бренда и мягкой «таблеткой» под иконкой.
 * Высота 56 px + safe-area; размытие под меню — содержимое видно сквозь него при прокрутке.
 * Положение — fixed внизу; оболочка ставит --driver-tabbar-h, чтобы экраны не заходили под меню.
 *
 * История — как у нижнего меню Android: «Рейс» — начальный раздел. Уход с него на другой раздел
 * добавляет шаг в историю, переходы между «Записями» и «Профилем» его заменяют, поэтому системная
 * «Назад» с любого раздела возвращает на «Рейс», а не закрывает приложение.
 */
import { CalendarClock, Map as MapIcon, UserRound, type LucideIcon } from 'lucide-react';
import { NavLink, useLocation, useNavigate, type Location } from 'react-router';
import { useT, type TKey } from '@/lib/i18n';
import { cn } from '@/ui';
import { useUnreadCount } from '../hooks/useNotifications';
import { haptic } from '../lib/haptics';
import { tabMove } from '../lib/tabHistory';
import { driverPaths } from '../routes';

interface TabItem {
  readonly to: string;
  readonly label: TKey;
  readonly icon: LucideIcon;
  /** Подсветка только при точном совпадении адреса (для «Рейс» — корень раздела). */
  readonly end?: boolean;
  /** Число уведомлений, ждущих действия, у значка (они открываются из профиля). */
  readonly badge?: boolean;
}

const TABS: readonly TabItem[] = [
  { to: driverPaths.home, label: 'driver.nav.trip', icon: MapIcon, end: true },
  { to: driverPaths.records, label: 'driver.nav.records', icon: CalendarClock },
  { to: driverPaths.profile, label: 'driver.nav.profile', icon: UserRound, badge: true },
];

/** Высота меню для CSS: 56 px и нижняя безопасная зона телефона. */
export const TABBAR_HEIGHT = 'calc(56px + env(safe-area-inset-bottom, 0px))';

/** Состояние перехода на раздел: под ним в истории лежит «Рейс» — «назад» туда, а не новый шаг. */
interface TabRouteState {
  overHome: true;
}

function isOverHome(location: Location): boolean {
  const state: unknown = location.state;
  return typeof state === 'object' && state !== null && (state as Partial<TabRouteState>).overHome === true;
}

/** Переход по меню разделов с правильной историей (см. шапку файла). */
function useTabNavigation(): (to: string) => void {
  const navigate = useNavigate();
  const location = useLocation();
  return (to) => {
    const overHome = isOverHome(location);
    const move = tabMove(location.pathname, to, overHome);
    // Под разделом в истории лежит «Рейс» — помечаем, чтобы «Рейс» в меню вернул туда, а не добавил шаг.
    const state: TabRouteState | undefined = to !== driverPaths.home && (move === 'push' || overHome) ? { overHome: true } : undefined;
    if (move === 'back') navigate(-1);
    else if (move === 'push') navigate(to, { state });
    else if (move === 'replace') navigate(to, { replace: true, state });
  };
}

function Badge({ count }: { count: number }) {
  if (count === 0) return null;
  return (
    <span
      aria-hidden="true"
      className="d-num absolute -right-2.5 -top-1 grid h-[18px] min-w-[18px] place-items-center rounded-full bg-danger px-1 text-[11px] font-bold leading-none text-[color:var(--d-on-danger)] ring-2 ring-surface"
    >
      {count > 9 ? '9+' : count}
    </span>
  );
}

export function BottomNav() {
  const t = useT();
  const unread = useUnreadCount();
  const go = useTabNavigation();
  return (
    <nav
      aria-label={t('driver.nav.label')}
      className="drv-bar fixed inset-x-0 bottom-0 z-30 border-t border-line pb-[env(safe-area-inset-bottom)]"
    >
      <ul className="mx-auto grid h-14 max-w-xl grid-cols-3">
        {TABS.map(({ to, label, icon: Icon, end, badge }) => {
          const name = t(label);
          const count = badge ? unread : 0;
          return (
            <li key={to} className="flex">
              <NavLink
                to={to}
                end={end}
                onClick={(event) => {
                  event.preventDefault();
                  haptic('tap');
                  go(to);
                }}
                aria-label={count > 0 ? `${name}: ${t('driver.nav.unread', { count })}` : undefined}
                className={({ isActive }) =>
                  cn(
                    'group flex flex-1 flex-col items-center justify-center gap-0.5 transition-colors',
                    isActive ? 'text-primary-ink' : 'text-ink-subtle active:text-ink',
                  )
                }
              >
                {({ isActive }) => (
                  <>
                    <span
                      className={cn(
                        'relative grid h-7 w-14 place-items-center rounded-full transition-colors duration-200',
                        isActive && 'bg-primary-soft',
                      )}
                    >
                      <Icon aria-hidden="true" className="size-6" strokeWidth={isActive ? 2.4 : 2} />
                      <Badge count={count} />
                    </span>
                    <span className={cn('text-xs/4', isActive ? 'font-semibold' : 'font-medium')}>{name}</span>
                  </>
                )}
              </NavLink>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
