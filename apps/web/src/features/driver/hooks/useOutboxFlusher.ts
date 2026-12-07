/**
 * Отправка очереди исходящих, когда появилась связь: при возврате сети, при открытии потока событий
 * и на всякий случай раз в 20 с, пока очередь не пуста. Действия уходят строго по порядку нажатий.
 * Если сервер отверг действие (оно устарело: рейс уже ушёл дальше), убираем его и говорим об этом.
 */
import { useQueryClient } from '@tanstack/react-query';
import { useCallback, useEffect, useRef } from 'react';
import { useApi } from '@/lib/auth';
import { useT } from '@/lib/i18n';
import { qk } from '@/lib/queryKeys';
import { useBrowserOnline, useConnectionStatus } from '@/lib/store';
import { toast } from '@/ui';
import { isOfflineError, performAction } from '../lib/visitActions';
import { outboxActions, outboxStore, useOutbox } from '../storage/outbox';
import { patchCurrentVisit } from './useCurrentVisit';

const RETRY_PERIOD_MS = 20_000;

export function useOutboxFlusher(): void {
  const api = useApi();
  const queryClient = useQueryClient();
  const t = useT();
  const pending = useOutbox().length;
  const browserOnline = useBrowserOnline();
  const streamOnline = useConnectionStatus() === 'online';
  const flushing = useRef(false);

  const flush = useCallback(async () => {
    if (flushing.current) return;
    flushing.current = true;
    let sent = 0;
    let dropped = 0;
    try {
      for (const entry of outboxStore.getState()) {
        try {
          const { visit } = await performAction(api, entry.action, entry.clientAt);
          outboxActions.remove(entry.id);
          patchCurrentVisit(queryClient, visit);
          sent += 1;
        } catch (error) {
          if (isOfflineError(error)) break;
          outboxActions.remove(entry.id);
          dropped += 1;
        }
      }
    } finally {
      flushing.current = false;
    }
    if (sent > 0) {
      toast.success(t('driver.outbox.sent', { count: sent }));
      await queryClient.invalidateQueries({ queryKey: qk.driver.all });
    }
    if (dropped > 0) toast.warning(t('driver.outbox.dropped', { count: dropped }));
  }, [api, queryClient, t]);

  useEffect(() => {
    if (pending > 0 && browserOnline) void flush();
  }, [pending, browserOnline, streamOnline, flush]);

  useEffect(() => {
    if (pending === 0) return;
    const timer = window.setInterval(() => void flush(), RETRY_PERIOD_MS);
    return () => window.clearInterval(timer);
  }, [pending, flush]);
}
