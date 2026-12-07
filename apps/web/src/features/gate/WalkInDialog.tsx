/**
 * Оформление машины без записи на КПП (PRODUCT.md S-04): номер, телефон, имя, груз.
 * Охраннику напоминаем обещание водителям: машина без записи не обгоняет записанных.
 */
import { formatPlate, isValidPlate, normalizePhone, normalizePlate } from '@tz/shared';
import { DoorOpen, Phone, User } from 'lucide-react';
import { useId, useState, type FormEvent } from 'react';
import { useBootstrap } from '@/lib/bootstrap';
import { useErrorMessage } from '@/lib/errors';
import { useT } from '@/lib/i18n';
import { toast } from '@/lib/toast';
import { Button, Modal, TextField } from '@/ui';
import type { GateActions } from './useGate';

export interface WalkInDialogProps {
  open: boolean;
  /** Номер из чтения камеры (можно исправить). */
  plate: string;
  readId: string | null;
  actions: GateActions;
  onClose: () => void;
  onDone: (readId: string | null) => void;
}

interface SelectFieldProps {
  label: string;
  value: string;
  onChange: (value: string) => void;
  options: ReadonlyArray<{ value: string; label: string }>;
}

function SelectField({ label, value, onChange, options }: SelectFieldProps) {
  const id = useId();
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className="text-sm font-semibold text-ink">
        {label}
      </label>
      <select
        id={id}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        className="h-11 rounded-xl border border-line-strong bg-surface px-3 text-base text-ink"
      >
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
    </div>
  );
}

function WalkInForm({
  plate: initialPlate,
  readId,
  actions,
  onClose,
  onDone,
}: Omit<WalkInDialogProps, 'open'>) {
  const t = useT();
  const describeError = useErrorMessage();
  const { materials, suppliers, materialName } = useBootstrap();
  const [plate, setPlate] = useState(formatPlate(initialPlate));
  const [phone, setPhone] = useState('');
  const [name, setName] = useState('');
  const [materialId, setMaterialId] = useState(materials[0]?.id ?? '');
  const [supplierId, setSupplierId] = useState('');
  const [submitted, setSubmitted] = useState(false);

  const normalizedPlate = normalizePlate(plate);
  const normalizedPhone = normalizePhone(phone);
  const plateError = normalizedPlate.length < 4 ? t('gate.walkIn.invalidPlate') : null;
  const phoneError = normalizedPhone === null ? t('gate.walkIn.invalidPhone') : null;
  const nameError = name.trim() === '' ? t('gate.walkIn.invalidName') : null;
  const supplierOptions = suppliers.filter((supplier) => supplier.materialIds.includes(materialId));

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setSubmitted(true);
    if (plateError || phoneError || nameError || normalizedPhone === null) return;
    actions.walkIn.mutate(
      {
        plate: normalizedPlate,
        phone: normalizedPhone,
        driverName: name.trim(),
        materialId,
        supplierId: supplierId || null,
        readId,
      },
      {
        onSuccess: ({ linkError }) => {
          const params = { plate: formatPlate(normalizedPlate) };
          if (linkError) {
            toast.warning(t('gate.walkIn.doneUnlinked', params), { description: describeError(linkError) });
          } else {
            toast.success(t('gate.walkIn.done', params));
          }
          onDone(readId);
        },
      },
    );
  };

  return (
    <form id="gate-walk-in" onSubmit={submit} noValidate className="flex flex-col gap-4">
      <p className="rounded-xl bg-primary-soft p-3 text-sm text-primary-ink">{t('gate.walkIn.fairness')}</p>
      <TextField
        label={t('gate.walkIn.plate')}
        hint={isValidPlate(normalizedPlate) ? t('gate.walkIn.plateHint') : t('gate.walkIn.foreignPlate')}
        error={submitted ? plateError : null}
        value={plate}
        onChange={(event) => setPlate(event.target.value.toUpperCase())}
        className="font-mono"
        autoComplete="off"
        maxLength={16}
      />
      <div className="grid gap-4 sm:grid-cols-2">
        <TextField
          label={t('gate.walkIn.phone')}
          hint={t('gate.walkIn.phoneHint')}
          error={submitted ? phoneError : null}
          value={phone}
          onChange={(event) => setPhone(event.target.value)}
          inputMode="tel"
          autoComplete="off"
          leading={<Phone />}
        />
        <TextField
          label={t('gate.walkIn.name')}
          error={submitted ? nameError : null}
          value={name}
          onChange={(event) => setName(event.target.value)}
          autoComplete="off"
          maxLength={80}
          leading={<User />}
        />
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <SelectField
          label={t('gate.walkIn.material')}
          value={materialId}
          onChange={(value) => {
            setMaterialId(value);
            setSupplierId('');
          }}
          options={materials.map((material) => ({ value: material.id, label: materialName(material.id) }))}
        />
        <SelectField
          label={t('gate.walkIn.supplier')}
          value={supplierId}
          onChange={setSupplierId}
          options={[
            { value: '', label: t('gate.walkIn.supplierNone') },
            ...supplierOptions.map((supplier) => ({ value: supplier.id, label: supplier.name })),
          ]}
        />
      </div>
      <div className="flex flex-wrap justify-end gap-3 pt-2">
        <Button variant="secondary" onClick={onClose}>
          {t('common.actions.cancel')}
        </Button>
        <Button
          type="submit"
          variant="success"
          icon={<DoorOpen aria-hidden="true" />}
          loading={actions.walkIn.isPending}
        >
          {t('gate.walkIn.submit')}
        </Button>
      </div>
    </form>
  );
}

export function WalkInDialog({ open, onClose, ...rest }: WalkInDialogProps) {
  const t = useT();
  return (
    <Modal open={open} onClose={onClose} title={t('gate.walkIn.title')} size="lg">
      {open && <WalkInForm key={rest.readId ?? rest.plate} onClose={onClose} {...rest} />}
    </Modal>
  );
}
