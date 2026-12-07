/**
 * «Не согласен с весом»: контрольное взвешивание на других весах или повторным заездом.
 * В Казахстане спор о весе без контрольного взвешивания проигрывается (drivers-ux, факт 14),
 * поэтому это не «жалоба диспетчеру», а записанная в журнал процедура.
 */
import { endpoints, type VisitDTO } from '@tz/shared';
import { Scale } from 'lucide-react';
import { useQueryClient } from '@tanstack/react-query';
import { useId, useState } from 'react';
import { useT } from '@/lib/i18n';
import { useApiMutation } from '@/lib/query';
import { qk } from '@/lib/queryKeys';
import { toast } from '@/ui';
import { patchCurrentVisit } from '../hooks/useCurrentVisit';
import { DButton, DriverSheet } from '../ui';

const MAX_COMMENT = 300;

export interface DisputeSheetProps {
  visit: VisitDTO;
  open: boolean;
  onClose: () => void;
}

export function DisputeSheet({ visit, open, onClose }: DisputeSheetProps) {
  const t = useT();
  const queryClient = useQueryClient();
  const commentId = useId();
  const [comment, setComment] = useState('');
  const dispute = useApiMutation(
    (api, text: string) =>
      api(endpoints.driverDisputeWeight, { params: { id: visit.id }, body: text ? { comment: text } : {} }),
    {
      invalidate: [qk.driver.all],
      onSuccess: (updated) => {
        patchCurrentVisit(queryClient, updated);
        toast.success(t('driver.receipt.disputed'));
        setComment('');
        onClose();
      },
    },
  );

  return (
    <DriverSheet
      open={open}
      onClose={onClose}
      title={t('driver.receipt.disputeTitle')}
      description={t('driver.receipt.disputeLead')}
      footer={
        <DButton block icon={<Scale />} loading={dispute.isPending} onClick={() => dispute.mutate(comment.trim())}>
          {t('driver.receipt.disputeSubmit')}
        </DButton>
      }
    >
      <div className="flex flex-col gap-2 pb-2">
        <label htmlFor={commentId} className="d-caption font-semibold">
          {t('driver.receipt.disputeComment')}
        </label>
        <textarea
          id={commentId}
          value={comment}
          maxLength={MAX_COMMENT}
          rows={3}
          onChange={(event) => setComment(event.target.value)}
          className="rounded-[10px] border border-line-strong bg-surface px-4 py-3 text-ink outline-none transition-[border-color,box-shadow] focus:border-primary focus:shadow-[0_0_0_3px_var(--color-primary-soft)]"
        />
      </div>
    </DriverSheet>
  );
}
