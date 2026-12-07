/**
 * Входящие уведомления: всё, что система сообщала по рейсам, — с временем и понятным текстом.
 * Список с разделителями; новое отмечено синей точкой. Открыл экран — значит прочитал
 * (через пару секунд, чтобы «новое» успели заметить). Кроме вопросов, на которые ещё можно ответить:
 * они закрываются ответом. Вопрос, на который ответить уже нельзя (машину вызвали на КПП, срок вышел),
 * тоже прочитан — иначе он держал бы число на вкладке «Профиль» до конца рейса.
 */
import type { DriverNotificationDTO, NotificationKind } from '@tz/shared';
import {
  Bell,
  CalendarCheck,
  CalendarClock,
  CircleCheckBig,
  Megaphone,
  Navigation,
  Scale,
  ShieldAlert,
  type LucideIcon,
} from 'lucide-react';
import { useEffect } from 'react';
import { useT } from '@/lib/i18n';
import { usePlantNow } from '@/lib/store';
import { cn } from '@/ui';
import { ScreenLayout } from '../components/ScreenLayout';
import { driverPaths } from '../routes';
import { useMoment } from '../hooks/useMoment';
import { useLiveVisits, useMarkNotificationsRead, useNotifications } from '../hooks/useNotifications';
import { useNotificationText } from '../hooks/useNotificationText';
import { needsAction } from '../lib/attention';
import { Empty, ListGroup, ListSkeleton } from '../ui';

const MARK_READ_DELAY_MS = 2_000;

/** Вопросы системы закрываются ответом водителя, а не открытием списка (см. model/prompts.ts), — пока на них можно ответить. */
const ANSWER_REQUIRED: ReadonlySet<NotificationKind> = new Set(['offer_earlier', 'stop_check']);

const KIND_ICON: Partial<Record<NotificationKind, LucideIcon>> = {
  booked: CalendarCheck,
  moved_later: CalendarClock,
  offer_earlier: CalendarClock,
  delay_ack: CalendarClock,
  called: Megaphone,
  call_reminder: Megaphone,
  leave_now: Navigation,
  weighed: Scale,
  reweigh_scheduled: Scale,
  platform_beam: Scale,
  scale_changed: Scale,
  completed: CircleCheckBig,
  hold: ShieldAlert,
};

function NotificationItem({ notification }: { notification: DriverNotificationDTO }) {
  const t = useT();
  // Сегодняшние — только время: «сегодня,» в каждой строке списка ничего не добавляет.
  const { moment: stamp } = useMoment();
  const textOf = useNotificationText();
  const { title, body } = textOf(notification);
  const Icon = KIND_ICON[notification.kind] ?? Bell;
  const unread = !notification.read;
  return (
    <li className="flex gap-3 px-4 py-3">
      <Icon aria-hidden="true" className={cn('mt-0.5 size-6 shrink-0', unread ? 'text-primary-ink' : 'text-ink-subtle')} />
      <div className="min-w-0 flex-1">
        <p className={unread ? 'font-semibold' : 'font-medium'}>{title}</p>
        {body && <p className="d-caption mt-0.5 text-ink-muted">{body}</p>}
        <p className="d-caption d-num mt-1 text-ink-subtle">{stamp(notification.at)}</p>
      </div>
      {unread && (
        <span className="mt-2 size-2.5 shrink-0 rounded-full bg-primary">
          <span className="sr-only">{t('driver.notificationsScreen.unread')}</span>
        </span>
      )}
    </li>
  );
}

export function NotificationsScreen() {
  const t = useT();
  const { notifications, isPending } = useNotifications();
  const { mutate: markRead } = useMarkNotificationsRead();
  const live = useLiveVisits();
  const now = usePlantNow(30_000);
  const sorted = [...notifications].sort((a, b) => b.at - a.at);
  const awaitsAnswer = (n: DriverNotificationDTO) => ANSWER_REQUIRED.has(n.kind) && needsAction(n, now, live);
  const unreadIds = sorted.filter((n) => !n.read && !awaitsAnswer(n)).map((n) => n.id);
  const unreadKey = unreadIds.join(',');

  useEffect(() => {
    if (unreadKey === '') return;
    const timer = window.setTimeout(() => markRead(unreadKey.split(',')), MARK_READ_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, [unreadKey, markRead]);

  let content;
  if (isPending) content = <ListSkeleton rows={4} />;
  else if (sorted.length === 0) content = <Empty icon={Bell} title={t('driver.notificationsScreen.empty')} />;
  else {
    content = (
      <ListGroup>
        {sorted.map((notification) => (
          <NotificationItem key={notification.id} notification={notification} />
        ))}
      </ListGroup>
    );
  }

  return (
    <ScreenLayout kind="sub" backTo={driverPaths.profile} title={t('notifications.title')}>
      {content}
    </ScreenLayout>
  );
}
