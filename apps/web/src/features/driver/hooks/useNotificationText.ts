/**
 * Текст уведомления на языке водителя: заголовок всегда, подробности — если сервер прислал
 * все нужные параметры (иначе лучше короче, чем «Новое окно {toWindow}»).
 */
import type { DriverNotificationDTO } from '@tz/shared';
import { useCallback, useMemo } from 'react';
import { useBootstrap } from '@/lib/bootstrap';
import { useT } from '@/lib/i18n';
import { useFormat } from '@/lib/useFormat';
import {
  formatNotificationParams,
  hasMissingParams,
  notificationBodyKey,
  type NotificationFormatDeps,
} from '../model/notificationParams';
import { useMoment } from './useMoment';

export interface NotificationText {
  title: string;
  body: string | null;
}

function useNotificationFormatDeps(): NotificationFormatDeps {
  const t = useT();
  const f = useFormat();
  const bootstrap = useBootstrap();
  // Время и окно не сегодня — с днём («завтра, 07:00–07:30»), иначе водитель приедет сегодня.
  const when = useMoment();
  return useMemo(
    () => ({
      moment: when.moment,
      window: when.window,
      kg: f.kg,
      minutes: f.minutes,
      plate: f.plate,
      gateName: (id) => bootstrap.gateName(id),
      scaleName: (id) => bootstrap.scaleName(id),
      materialName: (id) => bootstrap.materialName(id),
      pointName: (id) => bootstrap.pointName(id),
      reasonText: (code) => t(`driver.reasons.${code}`),
      slotMinutes: bootstrap.settings.slotMinutes,
    }),
    [t, f, bootstrap, when],
  );
}

export function useNotificationText(): (notification: DriverNotificationDTO) => NotificationText {
  const t = useT();
  const deps = useNotificationFormatDeps();
  return useCallback(
    (notification) => {
      const params = formatNotificationParams(notification.params, deps);
      const body = t(notificationBodyKey(notification.kind, notification.params), params);
      return {
        title: t(`notifications.${notification.kind}.title`),
        body: hasMissingParams(body) ? null : body.trim(),
      };
    },
    [t, deps],
  );
}
