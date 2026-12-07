/**
 * Диалоги действий над рейсом: перенос на другое окно, задержка с причиной, отмена с подтверждением.
 * Необратимые действия (отмена) — только после явного подтверждения, с последствиями словами.
 */
import { MINUTE, type VisitDTO } from '@tz/shared';
import { Ban, CalendarClock, ShieldAlert } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { useBootstrap } from '@/lib/bootstrap';
import { useT } from '@/lib/i18n';
import { useFormat } from '@/lib/useFormat';
import { Button, Modal, TextField } from '@/ui';
import { SlotPicker } from '../components/SlotPicker';
import { useCancelVisit, useHoldVisit, useMoveVisit } from '../data/actions';

interface DialogProps {
  visit: VisitDTO;
  open: boolean;
  onClose: () => void;
}

const REASON_MAX = 200;

export function MoveWindowDialog({ visit, open, onClose }: DialogProps) {
  const t = useT();
  const f = useFormat();
  const { settings } = useBootstrap();
  const move = useMoveVisit();
  const [slotStart, setSlotStart] = useState<number | null>(null);
  const plate = f.plate(visit.plate);
  const close = () => {
    setSlotStart(null);
    onClose();
  };
  const submit = () => {
    if (slotStart === null) return;
    move.mutate({ id: visit.id, slotStart }, { onSuccess: close });
  };
  const target = slotStart === null ? null : f.window(slotStart, slotStart + settings.slotMinutes * MINUTE);

  return (
    <Modal
      open={open}
      onClose={close}
      size="md"
      title={t('dispatcher.move.title', { plate })}
      description={t('dispatcher.move.description')}
      footer={
        <>
          <Button variant="ghost" onClick={close}>
            {t('common.actions.cancel')}
          </Button>
          <Button icon={<CalendarClock aria-hidden="true" />} disabled={slotStart === null} loading={move.isPending} onClick={submit}>
            {target ? t('dispatcher.move.submit', { window: target }) : t('dispatcher.move.pick')}
          </Button>
        </>
      }
    >
      <SlotPicker
        materialId={visit.materialId}
        supplierId={visit.supplierId}
        value={slotStart}
        onChange={setSlotStart}
        currentSlotStart={visit.slotStart}
        label={t('dispatcher.move.pick')}
      />
    </Modal>
  );
}

/** defaultReason — причина заранее (например, заголовок тревоги), диспетчер может её изменить. */
export function HoldDialog({ visit, open, onClose, defaultReason = '' }: DialogProps & { defaultReason?: string }) {
  const t = useT();
  const f = useFormat();
  const hold = useHoldVisit();
  const [reason, setReason] = useState(defaultReason);
  const trimmed = reason.trim();
  const close = () => {
    setReason(defaultReason);
    onClose();
  };
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!trimmed) return;
    hold.mutate({ id: visit.id, reason: trimmed }, { onSuccess: close });
  };

  return (
    <Modal
      open={open}
      onClose={close}
      size="sm"
      title={t('dispatcher.drawer.hold.title', { plate: f.plate(visit.plate) })}
      description={t('dispatcher.drawer.hold.description')}
    >
      <form onSubmit={submit} className="flex flex-col gap-4 pb-2">
        <TextField
          label={t('dispatcher.drawer.hold.reason')}
          hint={t('dispatcher.drawer.hold.reasonHint')}
          value={reason}
          maxLength={REASON_MAX}
          required
          onChange={(event) => setReason(event.target.value)}
        />
        <div className="flex justify-end gap-3">
          <Button variant="ghost" onClick={close}>
            {t('common.actions.cancel')}
          </Button>
          <Button type="submit" variant="danger" icon={<ShieldAlert aria-hidden="true" />} disabled={!trimmed} loading={hold.isPending}>
            {t('dispatcher.drawer.hold.submit')}
          </Button>
        </div>
      </form>
    </Modal>
  );
}

export function CancelDialog({ visit, open, onClose }: DialogProps) {
  const t = useT();
  const f = useFormat();
  const cancel = useCancelVisit();
  const [reason, setReason] = useState('');
  const close = () => {
    setReason('');
    onClose();
  };
  const submit = (event: FormEvent) => {
    event.preventDefault();
    const trimmed = reason.trim();
    cancel.mutate({ id: visit.id, reason: trimmed || undefined }, { onSuccess: close });
  };

  return (
    <Modal
      open={open}
      onClose={close}
      size="sm"
      title={t('dispatcher.drawer.cancel.title', { plate: f.plate(visit.plate) })}
      description={t('dispatcher.drawer.cancel.description')}
    >
      <form onSubmit={submit} className="flex flex-col gap-4 pb-2">
        <TextField
          label={t('dispatcher.drawer.cancel.reason')}
          value={reason}
          maxLength={REASON_MAX}
          onChange={(event) => setReason(event.target.value)}
        />
        <div className="flex justify-end gap-3">
          <Button variant="ghost" onClick={close}>
            {t('dispatcher.drawer.cancel.keep')}
          </Button>
          <Button type="submit" variant="danger" icon={<Ban aria-hidden="true" />} loading={cancel.isPending}>
            {t('dispatcher.drawer.cancel.submit')}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
