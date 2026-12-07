/**
 * «Освободить окно» одним нажатием — и благодарность: «Спасибо — вы освободили время для коллеги».
 * Положительное подкрепление вместо штрафа за неявку; окно сразу достаётся другим.
 */
import { endpoints, type VisitDTO } from '@tz/shared';
import { CalendarX } from 'lucide-react';
import { useT } from '@/lib/i18n';
import { useApiMutation } from '@/lib/query';
import { qk } from '@/lib/queryKeys';
import { toast } from '@/ui';
import { DButton, DriverSheet, SheetActions } from '../ui';

export interface ReleaseSheetProps {
  visit: VisitDTO;
  open: boolean;
  onClose: () => void;
}

export function ReleaseSheet({ visit, open, onClose }: ReleaseSheetProps) {
  const t = useT();
  const release = useApiMutation(
    (api, visitId: string) => api(endpoints.driverCancel, { params: { id: visitId }, body: {} }),
    {
      invalidate: [qk.driver.all],
      onSuccess: () => {
        toast.success(t('driver.release.thanks'));
        onClose();
      },
    },
  );

  return (
    <DriverSheet
      open={open}
      onClose={onClose}
      title={t('driver.release.title')}
      description={t('driver.release.lead')}
      footer={
        <SheetActions>
          <DButton
            block
            variant="danger"
            icon={<CalendarX />}
            loading={release.isPending}
            onClick={() => release.mutate(visit.id)}
          >
            {t('driver.release.confirm')}
          </DButton>
          <DButton block size="regular" variant="secondary" onClick={onClose}>
            {t('driver.release.cancel')}
          </DButton>
        </SheetActions>
      }
    />
  );
}
