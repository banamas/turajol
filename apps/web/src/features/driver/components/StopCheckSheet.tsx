/**
 * «Машина стоит. Всё в порядке?» — три больших ответа, без формы. Отвечать можно только на стоянке:
 * на ходу экран всё равно в режиме вождения.
 */
import type { VisitDTO } from '@tz/shared';
import { BedSingle, Navigation, Wrench } from 'lucide-react';
import type { ReactNode } from 'react';
import { useT, type TKey } from '@/lib/i18n';
import { toast } from '@/ui';
import { useMarkNotificationsRead } from '../hooks/useNotifications';
import { useVisitAction } from '../hooks/useVisitAction';
import type { StopCheckAnswer } from '../storage/outbox';
import { DButton, DriverSheet, type DButtonVariant } from '../ui';

const ANSWERS: ReadonlyArray<{
  answer: StopCheckAnswer;
  label: TKey;
  icon: ReactNode;
  variant: DButtonVariant;
}> = [
  { answer: 'driving', label: 'driver.stopCheck.driving', icon: <Navigation />, variant: 'primary' },
  { answer: 'resting', label: 'driver.stopCheck.resting', icon: <BedSingle />, variant: 'secondary' },
  { answer: 'breakdown', label: 'driver.stopCheck.breakdown', icon: <Wrench />, variant: 'secondary' },
];

export interface StopCheckSheetProps {
  visit: VisitDTO;
  /** Уведомление-вопрос: после ответа помечаем его прочитанным, и вопрос закрывается. */
  notificationId: string | null;
  open: boolean;
  onClose: () => void;
}

export function StopCheckSheet({ visit, notificationId, open, onClose }: StopCheckSheetProps) {
  const t = useT();
  const action = useVisitAction();
  const markRead = useMarkNotificationsRead();

  const answer = (value: StopCheckAnswer) =>
    action.mutate(
      { kind: 'stopCheck', visitId: visit.id, answer: value },
      {
        onSuccess: () => {
          if (notificationId !== null) markRead.mutate([notificationId]);
          toast.success(
            value === 'breakdown' ? t('driver.breakdown.doneTitle') : t('driver.stopCheck.thanks'),
          );
          onClose();
        },
      },
    );

  return (
    <DriverSheet
      open={open}
      onClose={onClose}
      title={t('driver.stopCheck.title')}
      description={t('driver.stopCheck.lead')}
    >
      <div className="flex flex-col gap-2 pb-2">
        {ANSWERS.map(({ answer: value, label, icon, variant }) => (
          <DButton
            key={value}
            block
            variant={variant}
            icon={icon}
            loading={
              action.isPending && action.variables?.kind === 'stopCheck' && action.variables.answer === value
            }
            disabled={action.isPending}
            onClick={() => answer(value)}
          >
            {t(label)}
          </DButton>
        ))}
      </div>
    </DriverSheet>
  );
}
