/**
 * Тревоги про эти весы, которые весовщику нужно видеть прямо в главном ответе экрана:
 *  - platform_beam — колесо на краю платформы дольше ~20 с: сервер уже отправил водителю подсказку;
 *  - scale_offline — нет связи с терминалом: очередь этих весов направлена на другие.
 *
 * Общий список тревог (GET /api/alerts) весовщику не положен — это экран диспетчера. Нерешённые тревоги
 * своих весов сервер отдаёт вместе с состоянием весов (GET /api/scales/:id, поле alerts): экран, открытый
 * посреди сбоя (в демо — по ссылке «Смотрите» в новой вкладке), сразу пишет, куда ушла очередь.
 * Тревога открылась, принята или закрыта (событие `alert`) — состояние весов перечитываем; сброс демо
 * перечитывает все запросы сам (lib/invalidation).
 */
import { useQueryClient } from '@tanstack/react-query';
import type { AlertDTO, AlertType } from '@tz/shared';
import { useMemo } from 'react';
import { qk } from '@/lib/queryKeys';
import { useServerEvent } from '@/lib/realtime';

export interface ScaleAlerts {
  /** Открытая тревога «колесо на краю» на этих весах. */
  beam: AlertDTO | null;
  /** Открытая тревога «весы без связи» по этим весам. */
  offline: AlertDTO | null;
}

/** Какие тревоги следим: только про весы. */
const SCALE_ALERT_TYPES: ReadonlySet<AlertType> = new Set(['platform_beam', 'scale_offline']);

/** Тревога относится к этим весам (сервер кладёт id весов в params.scaleId). */
function aboutScale(alert: AlertDTO, scaleId: string): boolean {
  return alert.params.scaleId === scaleId;
}

/** Событие `alert` меняет то, что экран весов знает о своих тревогах. */
export function concernsScale(alert: AlertDTO, scaleId: string): boolean {
  return SCALE_ALERT_TYPES.has(alert.type) && aboutScale(alert, scaleId);
}

/** Самая свежая не закрытая тревога типа type по весам scaleId. */
export function latestScaleAlert(
  alerts: Iterable<AlertDTO>,
  scaleId: string,
  type: AlertType,
): AlertDTO | null {
  let latest: AlertDTO | null = null;
  for (const alert of alerts) {
    if (alert.type !== type || alert.status === 'resolved' || !aboutScale(alert, scaleId)) continue;
    if (!latest || alert.at > latest.at) latest = alert;
  }
  return latest;
}

/** open — нерешённые тревоги весов из ответа сервера; undefined — сервер их не прислал (старая версия). */
export function useScaleAlerts(scaleId: string, open: readonly AlertDTO[] | undefined): ScaleAlerts {
  const queryClient = useQueryClient();
  useServerEvent('alert', (alert) => {
    if (!concernsScale(alert, scaleId)) return;
    void queryClient.invalidateQueries({ queryKey: qk.scale(scaleId) });
  });
  return useMemo(() => {
    const list = open ?? [];
    return {
      beam: latestScaleAlert(list, scaleId, 'platform_beam'),
      offline: latestScaleAlert(list, scaleId, 'scale_offline'),
    };
  }, [open, scaleId]);
}
