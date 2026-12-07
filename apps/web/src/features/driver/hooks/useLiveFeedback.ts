/**
 * Живая обратная связь по событиям сервера:
 *  - новое уведомление → всплывающая подсказка (+ вибрация для важных); показанное при открытом
 *    приложении сразу прочитано — число на вкладке только о пропущенном;
 *    вызов на КПП, «заехать раньше» и «всё в порядке?» показываются своими экранами, а не тостом;
 *    ответ на только что нажатое «Опаздываю» уже показан листом результата — без повтора;
 *  - водитель сам освободил окно → только благодарность листа «Освободить окно», без красного тоста;
 *  - рейс завершён → квитанция («сильный финал»), один раз на рейс: на вкладке «Рейс», а если там
 *    уже следующая запись — на экране «Итоги рейса»; посреди записи на новое окно — тост со ссылкой,
 *    запись не прерываем.
 */
import { isFinalStatus, type DriverNotificationDTO, type NotificationKind, type VisitDTO } from '@tz/shared';
import { useQueryClient } from '@tanstack/react-query';
import { useRef } from 'react';
import { useLocation, useNavigate } from 'react-router';
import { useT } from '@/lib/i18n';
import { qk } from '@/lib/queryKeys';
import { useServerEvent } from '@/lib/realtime';
import { useFormat } from '@/lib/useFormat';
import { toast, type ToastInput } from '@/ui';
import { actionEcho } from '../lib/actionEcho';
import { NOTICE_VIBRATION, vibrate } from '../lib/alertSound';
import { driverPaths } from '../routes';
import { rememberTrip } from '../storage/offlineCache';
import { useDriverSubject } from './useDriverProfile';
import { useMarkNotificationsRead } from './useNotifications';
import { useNotificationText } from './useNotificationText';

/**
 * Эти уведомления открывают свой экран («Вы записаны», итог рейса) — тост был бы дублем.
 * Запись по телефону через диспетчера водитель всё равно увидит на «Мой рейс» и в уведомлениях.
 */
const OWN_SCREEN: ReadonlySet<NotificationKind> = new Set(['booked', 'completed']);

/** Вызов на КПП и вопросы системы — свои экраны; прочитанными их делает ответ водителя (PromptHost). */
const ANSWERED_ON_SCREEN: ReadonlySet<NotificationKind> = new Set(['called', 'offer_earlier', 'stop_check']);

const TONE: Partial<Record<NotificationKind, NonNullable<ToastInput['tone']>>> = {
  booked: 'success',
  gate_passed: 'success',
  weighed: 'success',
  breakdown_ack: 'success',
  delay_ack: 'success',
  moved_later: 'warning',
  call_reminder: 'warning',
  confirm_request: 'warning',
  leave_now: 'warning',
  hold: 'warning',
  platform_beam: 'warning',
  scale_changed: 'warning',
  no_show: 'danger',
  // Отмена диспетчером — красным; свою отмену водитель видит благодарностью (см. isOwnCancel).
  cancelled: 'danger',
};

/** Ответы на «Опаздываю» и «Поломка»: их уже показал лист результата (см. lib/actionEcho). */
const SHEET_ANSWERS: ReadonlySet<NotificationKind> = new Set(['delay_ack', 'moved_later', 'breakdown_ack']);

const VIBRATE: ReadonlySet<NotificationKind> = new Set([
  'call_reminder',
  'confirm_request',
  'leave_now',
  'moved_later',
  'hold',
  // Водитель в кабине на весах или едет к ним: без вибрации тост легко пропустить.
  'platform_beam',
  'scale_changed',
]);

/** Водитель сам освободил окно: ему уже сказали «Спасибо» — красный тост «Запись отменена» был бы дублем. */
function isOwnCancel(notification: DriverNotificationDTO): boolean {
  return notification.kind === 'cancelled' && notification.params.byDriver === true;
}

/** Экраны записи на окно: их не прерываем переходом на квитанцию. */
const BOOKING_PATHS = ['/driver/book', '/driver/reschedule'] as const;

interface CurrentData {
  readonly visit: VisitDTO | null;
  readonly upcoming: readonly VisitDTO[];
}

export function useLiveFeedback(): void {
  const t = useT();
  const f = useFormat();
  const textOf = useNotificationText();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { pathname } = useLocation();
  const subject = useDriverSubject();
  const { mutate: markRead } = useMarkNotificationsRead();
  const celebrated = useRef(new Set<string>());

  useServerEvent('notification', (notification) => {
    // Вызов, вопросы и «заехать раньше» закрываются ответом водителя на своём экране.
    if (ANSWERED_ON_SCREEN.has(notification.kind)) return;
    // Водитель видит приложение — показанное (экран «Вы записаны», квитанция, лист, подсказка) прочитано:
    // число на вкладке — только о том, что он мог пропустить.
    const seen = document.visibilityState === 'visible';
    if (OWN_SCREEN.has(notification.kind)) {
      if (seen) markRead([notification.id]);
      return;
    }
    if (isOwnCancel(notification)) {
      markRead([notification.id]);
      return;
    }
    if (SHEET_ANSWERS.has(notification.kind) && actionEcho.consume(notification.visitId)) {
      markRead([notification.id]);
      return;
    }
    const { title, body } = textOf(notification);
    toast.show({ title, description: body ?? undefined, tone: TONE[notification.kind] ?? 'info' });
    if (VIBRATE.has(notification.kind)) vibrate(NOTICE_VIBRATION);
    if (seen) markRead([notification.id]);
  });

  useServerEvent('visit', (visit: VisitDTO) => {
    if (visit.status !== 'completed' || celebrated.current.has(visit.id)) return;
    celebrated.current.add(visit.id);
    if (subject !== null) rememberTrip(subject, visit);
    const summary = driverPaths.trip(visit.id);
    // Посреди записи на окно — не уводим: тост с переходом к итогам.
    if (BOOKING_PATHS.some((path) => pathname.startsWith(path))) {
      toast.show({
        title: t('driver.trip.doneTitle'),
        description: visit.weights.netKg === null ? undefined : t('driver.map.pill.net', { weight: f.kgAsTonnes(visit.weights.netKg) }),
        tone: 'success',
        action: { label: t('driver.actions.tripSummary'), onClick: () => navigate(summary) },
      });
      return;
    }
    // Есть другая живая запись — вкладка «Рейс» сразу переключится на неё, и квитанция пропадёт:
    // показываем её на экране «Итоги рейса».
    const current = queryClient.getQueryData<CurrentData>(qk.driver.current);
    const another = [current?.visit ?? null, ...(current?.upcoming ?? [])].some(
      (other) => other !== null && other.id !== visit.id && !isFinalStatus(other.status),
    );
    if (another) navigate(summary, { state: { celebrate: true } });
    // Квитанция — в шторке над картой рейса; водитель на другой вкладке — переводим туда.
    else if (pathname !== driverPaths.home) navigate(driverPaths.home);
  });
}
