/**
 * Всё, что система сама показывает поверх любого экрана водителя, — по важности:
 *  1) вызов на КПП (поверх карты, со звуком) — пока водитель не ответит «Еду»;
 *  2) режим вождения — пока машина едет (вопросы ждут остановки: отвечать на ходу нельзя);
 *  3) вопросы системы: «Можно заехать раньше» (с обратным отсчётом) и «Машина стоит — всё в порядке?».
 * Какой из них сейчас на экране — usePromptKind: оболочка прячет меню разделов на время вызова
 * и режима вождения.
 */
import type { DriverNotificationDTO, VisitDTO } from '@tz/shared';
import { useState } from 'react';
import { usePlantNow } from '@/lib/store';
import { pickPrompt } from '../model/prompts';
import { useDrivingMode } from '../hooks/useDrivingMode';
import { useMarkNotificationsRead } from '../hooks/useNotifications';
import { useVisitAction } from '../hooks/useVisitAction';
import { useCalledGateId } from '../hooks/useVisitView';
import { callKey, prefsActions, usePrefs } from '../storage/prefs';
import { CallAlert } from './CallAlert';
import { DrivingOverlay } from './DrivingOverlay';
import { OfferSheet } from './OfferSheet';
import { StopCheckSheet } from './StopCheckSheet';

function useCallAck(visit: VisitDTO, notifications: readonly DriverNotificationDTO[]) {
  const action = useVisitAction();
  const { mutate: markRead } = useMarkNotificationsRead();
  // Ошибка сервера (обрыв связи уходит в очередь и снимает тревогу): карточка остаётся, водитель пробует снова.
  const [failures, setFailures] = useState(0);
  const ack = () =>
    action.mutate(
      { kind: 'ackCall', visitId: visit.id },
      {
        onError: () => setFailures((n) => n + 1),
        // И при отправке сразу, и при постановке в очередь без связи: водитель уже едет — тревогу снимаем.
        onSuccess: () => {
          prefsActions.ackCall(callKey(visit.id, visit.times.calledAt));
          const callIds = notifications
            .filter(
              (n) => n.visitId === visit.id && !n.read && (n.kind === 'called' || n.kind === 'call_reminder'),
            )
            .map((n) => n.id);
          if (callIds.length > 0) markRead(callIds);
        },
      },
    );
  return { ack, acking: action.isPending, failures };
}

function ActiveCall({
  visit,
  notifications,
}: {
  visit: VisitDTO;
  notifications: readonly DriverNotificationDTO[];
}) {
  const gateId = useCalledGateId(visit, notifications);
  const { ack, acking, failures } = useCallAck(visit, notifications);
  return (
    <CallAlert visit={visit} gateId={gateId} notifications={notifications} onAck={ack} acking={acking} failures={failures} />
  );
}

function SystemQuestion({
  visit,
  notifications,
}: {
  visit: VisitDTO;
  notifications: readonly DriverNotificationDTO[];
}) {
  const now = usePlantNow(5_000);
  const { mutate: markRead } = useMarkNotificationsRead();
  const prompt = pickPrompt(notifications, visit, now);
  if (prompt === null) return null;
  const dismiss = () => markRead([prompt.notification.id]);
  if (prompt.kind === 'offer')
    return <OfferSheet key={prompt.decisionId} visit={visit} prompt={prompt} onClose={dismiss} />;
  return <StopCheckSheet visit={visit} notificationId={prompt.notification.id} open onClose={dismiss} />;
}

export type PromptKind = 'call' | 'driving' | 'question';

/** Что система сейчас показывает поверх экрана (вопрос — если он вообще возможен для рейса). */
export function usePromptKind(visit: VisitDTO | null): PromptKind | null {
  const driving = useDrivingMode();
  const ackedCalls = usePrefs((prefs) => prefs.ackedCalls);
  const calling =
    visit !== null &&
    visit.status === 'called' &&
    !ackedCalls.includes(callKey(visit.id, visit.times.calledAt));
  if (calling) return 'call';
  if (driving.active) return 'driving';
  return visit !== null ? 'question' : null;
}

export interface PromptHostProps {
  visit: VisitDTO | null;
  notifications: readonly DriverNotificationDTO[];
}

export function PromptHost({ visit, notifications }: PromptHostProps) {
  const driving = useDrivingMode();
  const kind = usePromptKind(visit);
  if (visit !== null && kind === 'call') return <ActiveCall visit={visit} notifications={notifications} />;
  if (kind === 'driving')
    return <DrivingOverlay visit={visit} notifications={notifications} preview={driving.preview} />;
  if (visit !== null && kind === 'question') return <SystemQuestion visit={visit} notifications={notifications} />;
  return null;
}
