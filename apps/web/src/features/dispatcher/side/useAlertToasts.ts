/**
 * Тост о новой тревоге (кроме справочных): диспетчер может смотреть на карту, а не на панель.
 * Событие `alert` приходит и при принятии/решении — показываем только первое появление открытой тревоги.
 */
import { useRef } from 'react';
import { useT } from '@/lib/i18n';
import { useServerEvent } from '@/lib/realtime';
import { toast } from '@/lib/toast';
import { useDispatcherData } from '../data/snapshot';
import { useMapFocus } from '../map/mapFocus';
import { useAlertText } from '../text/alertText';

export function useAlertToasts(): void {
  const t = useT();
  const describe = useAlertText();
  const { showVisit } = useMapFocus();
  const { snapshot } = useDispatcherData();
  // Тревоги, которые уже были на экране при открытии, не всплывают: сервер присылает их снова при каждом обновлении.
  const shown = useRef<Set<string> | null>(null);
  shown.current ??= new Set(snapshot.alerts.map((a) => a.id));
  useServerEvent('alert', (alert) => {
    const seen = shown.current;
    if (!seen || alert.status !== 'open' || alert.severity === 'info' || seen.has(alert.id)) return;
    seen.add(alert.id);
    const { title, text } = describe(alert);
    const visitId = alert.visitId;
    const show = alert.severity === 'critical' ? toast.error : toast.warning;
    show(title, {
      description: text,
      action: visitId ? { label: t('dispatcher.decide.toastAction'), onClick: () => showVisit(visitId) } : undefined,
    });
  });
}
