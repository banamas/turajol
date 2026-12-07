/**
 * «Записать водителя»: диспетчер записывает водителя без смартфона по звонку (ему уйдёт SMS с окном)
 * или регистрирует машину, приехавшую без записи (обслуживается в свободные окна, записанных не обгоняет).
 */
import { MINUTE, normalizePhone, normalizePlate } from '@tz/shared';
import { PhoneCall, UserPlus } from 'lucide-react';
import { useMemo, useState, type FormEvent } from 'react';
import { useBootstrap } from '@/lib/bootstrap';
import { useT } from '@/lib/i18n';
import { toast } from '@/lib/toast';
import { useFormat } from '@/lib/useFormat';
import { Button, Modal, Segmented, TextField } from '@/ui';
import { SelectField } from '../components/SelectField';
import { SlotPicker } from '../components/SlotPicker';
import { useCreateVisit } from '../data/actions';
import { useOpenVisit } from '../data/visitDrawer';

type Mode = 'call' | 'walk_in';

interface FormState {
  mode: Mode;
  phone: string;
  name: string;
  plate: string;
  materialId: string;
  /** '' — не указан. */
  supplierId: string;
  slotStart: number | null;
}

const PLATE_MIN = 4;
const PLATE_MAX = 16;
/** Маска и пример — не переводятся (латиница номера одинакова на всех языках). */
const PHONE_MASK = '+7 7XX XXX XX XX';
const PLATE_EXAMPLE = '245KZA02';

interface FormErrors {
  phone: boolean;
  name: boolean;
  plate: boolean;
  slot: boolean;
}

function validate(form: FormState): FormErrors {
  const plate = normalizePlate(form.plate);
  return {
    phone: normalizePhone(form.phone) === null,
    name: form.name.trim().length === 0,
    plate: plate.length < PLATE_MIN || plate.length > PLATE_MAX,
    slot: form.mode === 'call' && form.slotStart === null,
  };
}

export interface CreateVisitModalProps {
  open: boolean;
  onClose: () => void;
}

export function CreateVisitModal({ open, onClose }: CreateVisitModalProps) {
  const t = useT();
  const f = useFormat();
  const { materials, suppliers, settings } = useBootstrap();
  const create = useCreateVisit();
  const openVisit = useOpenVisit();
  /** Единственного поставщика материала подставляем сразу — диспетчеру на один выбор меньше. */
  const soleSupplier = (materialId: string): string => {
    const matching = suppliers.filter((s) => s.materialIds.includes(materialId));
    return matching.length === 1 ? matching[0]!.id : '';
  };
  const initial = (): FormState => {
    const materialId = materials[0]?.id ?? '';
    return { mode: 'call', phone: '', name: '', plate: '', materialId, supplierId: soleSupplier(materialId), slotStart: null };
  };
  const [form, setForm] = useState<FormState>(initial);
  const [submitted, setSubmitted] = useState(false);
  const errors = validate(form);
  const show = (failed: boolean) => submitted && failed;

  const supplierOptions = useMemo(
    () => [
      { value: '', label: t('dispatcher.create.noSupplier') },
      ...suppliers.filter((s) => s.materialIds.includes(form.materialId)).map((s) => ({ value: s.id, label: s.name })),
    ],
    [suppliers, form.materialId, t],
  );
  const materialOptions = materials.map((m) => ({ value: m.id, label: f.text(m.name) }));

  const update = <K extends keyof FormState>(key: K, value: FormState[K]) => setForm((current) => ({ ...current, [key]: value }));
  const close = () => {
    setForm(initial());
    setSubmitted(false);
    onClose();
  };

  const submit = (event: FormEvent) => {
    event.preventDefault();
    setSubmitted(true);
    const phone = normalizePhone(form.phone);
    if (Object.values(errors).some(Boolean) || phone === null) return;
    const plate = normalizePlate(form.plate);
    const slotStart = form.mode === 'call' ? form.slotStart : null;
    create.mutate(
      {
        plate,
        phone,
        driverName: form.name.trim(),
        materialId: form.materialId,
        supplierId: form.supplierId || null,
        waybillId: null,
        slotStart,
        channel: form.mode,
      },
      {
        onSuccess: (visit) => {
          toast.success(
            slotStart === null
              ? t('dispatcher.create.registered', { plate: f.plate(plate) })
              : t('dispatcher.create.booked', { plate: f.plate(plate), window: f.window(slotStart, slotStart + settings.slotMinutes * MINUTE) }),
          );
          close();
          openVisit(visit.id);
        },
      },
    );
  };

  return (
    <Modal
      open={open}
      onClose={close}
      size="lg"
      title={t('dispatcher.create.title')}
      footer={
        <>
          <Button variant="ghost" onClick={close}>
            {t('common.actions.cancel')}
          </Button>
          <Button type="submit" form="tz-create-visit" icon={<UserPlus aria-hidden="true" />} loading={create.isPending}>
            {t(form.mode === 'call' ? 'dispatcher.create.submit' : 'dispatcher.create.submitWalkIn')}
          </Button>
        </>
      }
    >
      <form id="tz-create-visit" noValidate onSubmit={submit} className="flex flex-col gap-4 pb-2">
        <div className="flex flex-col gap-2">
          <Segmented
            label={t('dispatcher.create.mode')}
            value={form.mode}
            onChange={(mode) => update('mode', mode)}
            block
            options={[
              { value: 'call', label: t('dispatcher.create.modes.call'), icon: <PhoneCall aria-hidden="true" /> },
              { value: 'walk_in', label: t('dispatcher.create.modes.walk_in'), icon: <UserPlus aria-hidden="true" /> },
            ]}
          />
          <p className="text-sm text-ink-muted">{t(`dispatcher.create.modeHint.${form.mode}`)}</p>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <TextField
            label={t('dispatcher.create.phone')}
            hint={t('dispatcher.create.phoneHint', { mask: PHONE_MASK })}
            type="tel"
            inputMode="tel"
            autoComplete="off"
            value={form.phone}
            error={show(errors.phone) ? t('dispatcher.create.phoneInvalid') : null}
            onChange={(event) => update('phone', event.target.value)}
          />
          <TextField
            label={t('dispatcher.create.name')}
            autoComplete="off"
            maxLength={80}
            value={form.name}
            error={show(errors.name) ? t('dispatcher.create.nameInvalid') : null}
            onChange={(event) => update('name', event.target.value)}
          />
          <TextField
            label={t('dispatcher.create.plate')}
            hint={t('dispatcher.create.plateHint', { example: f.plate(PLATE_EXAMPLE) })}
            autoComplete="off"
            autoCapitalize="characters"
            maxLength={PLATE_MAX + 4}
            className="[&_input]:font-mono [&_input]:uppercase"
            value={form.plate}
            error={show(errors.plate) ? t('dispatcher.create.plateInvalid') : null}
            onChange={(event) => update('plate', event.target.value)}
          />
          <SelectField
            label={t('dispatcher.create.material')}
            options={materialOptions}
            value={form.materialId}
            onChange={(event) => {
              const materialId = event.target.value;
              setForm((current) => ({ ...current, materialId, supplierId: soleSupplier(materialId), slotStart: null }));
            }}
          />
          <SelectField
            label={t('dispatcher.create.supplier')}
            options={supplierOptions}
            value={form.supplierId}
            className="sm:col-span-2"
            onChange={(event) => update('supplierId', event.target.value)}
          />
        </div>

        {form.mode === 'call' && (
          <fieldset className="flex flex-col gap-2">
            <legend className="mb-1.5 text-sm font-semibold text-ink">{t('dispatcher.create.window')}</legend>
            <SlotPicker
              materialId={form.materialId}
              supplierId={form.supplierId || null}
              value={form.slotStart}
              onChange={(slotStart) => update('slotStart', slotStart)}
              label={t('dispatcher.create.window')}
            />
            {show(errors.slot) && <p className="text-sm font-medium text-danger-ink">{t('dispatcher.create.windowRequired')}</p>}
          </fieldset>
        )}
      </form>
    </Modal>
  );
}
