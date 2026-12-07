/**
 * «Поломка»: одно подтверждение — и водитель знает главное: приоритет сохранён на 24 ч,
 * окно не пропадёт зря (его отдадут коллегам), а после ремонта система сама подберёт новое.
 */
import type { VisitDTO } from '@tz/shared';
import { ShieldCheck, Wrench } from 'lucide-react';
import { useState } from 'react';
import { useT } from '@/lib/i18n';
import { useVisitAction, type ActionOutcome } from '../hooks/useVisitAction';
import { actionEcho } from '../lib/actionEcho';
import { DButton, DriverSheet, SheetActions } from '../ui';

export interface BreakdownSheetProps {
  visit: VisitDTO;
  open: boolean;
  onClose: () => void;
}

export function BreakdownSheet({ visit, open, onClose }: BreakdownSheetProps) {
  const t = useT();
  const action = useVisitAction();
  const [outcome, setOutcome] = useState<ActionOutcome | null>(null);

  const close = () => {
    setOutcome(null);
    onClose();
  };

  // Ответ сервера («приоритет сохранён») покажет этот лист — тост с той же фразой не нужен.
  const confirm = () => {
    actionEcho.expect(visit.id);
    action.mutate(
      { kind: 'breakdown', visitId: visit.id },
      {
        onSuccess: (result) => {
          if (!result.sent) actionEcho.cancel(visit.id);
          setOutcome(result);
        },
        onError: () => actionEcho.cancel(visit.id),
      },
    );
  };

  if (outcome !== null) {
    return (
      <DriverSheet
        open={open}
        onClose={close}
        title={t('driver.breakdown.doneTitle')}
        footer={
          <DButton block onClick={close}>
            {t('driver.delay.ok')}
          </DButton>
        }
      >
        <p className="flex items-start gap-3 pb-2">
          <ShieldCheck aria-hidden="true" className="size-6 shrink-0 text-success-ink" />
          {outcome.sent ? t('driver.breakdown.doneBody') : t('driver.outbox.queuedBody')}
        </p>
      </DriverSheet>
    );
  }

  return (
    <DriverSheet
      open={open}
      onClose={close}
      title={t('driver.breakdown.title')}
      description={t('driver.breakdown.lead')}
      footer={
        <SheetActions>
          <DButton block variant="danger" icon={<Wrench />} loading={action.isPending} onClick={confirm}>
            {t('driver.breakdown.confirm')}
          </DButton>
          <DButton block size="regular" variant="secondary" onClick={close}>
            {t('driver.breakdown.cancel')}
          </DButton>
        </SheetActions>
      }
    />
  );
}
