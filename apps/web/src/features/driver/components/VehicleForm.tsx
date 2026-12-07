/**
 * Добавление машины: госномер — полем в виде настоящего номера (вводится один раз — дальше камера
 * узнаёт сама) и тип кузова — карточками с силуэтом машины сбоку. Используется при первом входе
 * и в профиле («Добавить машину»). Кнопка отправки — внизу экрана (её рисует каркас экрана),
 * поэтому состояние формы вынесено в хук useVehicleForm.
 */
import { VEHICLE_TYPES, type VehicleDTO, type VehicleType } from '@tz/shared';
import { Check, Plus } from 'lucide-react';
import { useId, useState, type FormEvent } from 'react';
import { useErrorMessage } from '@/lib/errors';
import { useT } from '@/lib/i18n';
import { cn } from '@/ui';
import { useAddVehicle } from '../hooks/useVehicles';
import { haptic } from '../lib/haptics';
import { plateInputState } from '../model/inputMasks';
import { DButton } from '../ui';
import { PlateInput } from './PlateInput';
import { TruckSilhouette } from './TruckSilhouette';

export interface VehicleFormState {
  formId: string;
  plate: string;
  setPlate: (plate: string) => void;
  type: VehicleType;
  setType: (type: VehicleType) => void;
  submitted: boolean;
  pending: boolean;
  error: string | null;
  submit: (event: FormEvent) => void;
}

export function useVehicleForm(onAdded: (vehicle: VehicleDTO) => void): VehicleFormState {
  const describeError = useErrorMessage();
  const formId = useId();
  const [plate, setPlate] = useState('');
  const [type, setType] = useState<VehicleType>('dump_truck');
  const [submitted, setSubmitted] = useState(false);
  const add = useAddVehicle();

  const submit = (event: FormEvent) => {
    event.preventDefault();
    setSubmitted(true);
    if (plateInputState(plate).status !== 'valid') {
      haptic('error');
      return;
    }
    add.mutate(
      { plate, type },
      {
        onSuccess: (vehicle) => {
          haptic('success');
          onAdded(vehicle);
        },
      },
    );
  };

  return {
    formId,
    plate,
    setPlate,
    type,
    setType,
    submitted,
    pending: add.isPending,
    error: add.isError ? describeError(add.error) : null,
    submit,
  };
}

/**
 * Тип кузова — карточка с силуэтом: водитель узнаёт свою машину, а не читает названия.
 * Имя для диктора — та же подпись, что под силуэтом (силуэт скрыт от диктора).
 */
function TypeCard({ type, checked, onSelect }: { type: VehicleType; checked: boolean; onSelect: () => void }) {
  const t = useT();
  const label = t(`driver.vehicleTypes.${type}`);
  return (
    <button
      type="button"
      role="radio"
      aria-checked={checked}
      aria-label={label}
      onClick={() => {
        haptic('tap');
        onSelect();
      }}
      className={cn(
        'drv-tap relative flex flex-col items-start gap-1 rounded-xl border-2 bg-surface px-3 pb-2.5 pt-2 text-left',
        checked ? 'border-primary bg-primary-soft' : 'border-line hover:border-line-strong',
      )}
    >
      <TruckSilhouette type={type} className={cn('h-12 w-full', checked ? 'text-primary-ink' : 'text-ink')} />
      <span className="d-caption font-semibold leading-5">{label}</span>
      {checked && (
        <span aria-hidden="true" className="absolute right-2 top-2 grid size-5 place-items-center rounded-full bg-primary text-[color:var(--d-on-primary)]">
          <Check className="size-3.5" strokeWidth={3} />
        </span>
      )}
    </button>
  );
}

export function VehicleForm({ form }: { form: VehicleFormState }) {
  const t = useT();
  const typeLabel = t('driver.onboarding.vehicle.typeLabel');
  return (
    <form id={form.formId} onSubmit={form.submit} className="flex flex-col gap-6" noValidate>
      <PlateInput value={form.plate} onChange={form.setPlate} showErrors={form.submitted} autoFocus />
      <section className="flex flex-col gap-2">
        {/* Подпись — как у поля «Госномер» выше: в одной форме подписи одинаковые. */}
        <h2 className="d-caption font-semibold">{typeLabel}</h2>
        <div role="radiogroup" aria-label={typeLabel} className="grid grid-cols-2 gap-2">
          {VEHICLE_TYPES.map((value) => (
            <TypeCard key={value} type={value} checked={value === form.type} onSelect={() => form.setType(value)} />
          ))}
        </div>
      </section>
      {form.error && <p className="font-medium text-danger-ink">{form.error}</p>}
    </form>
  );
}

/** Кнопка «Добавить машину» для низа экрана: отправляет форму по её id. */
export function VehicleSubmit({ form }: { form: VehicleFormState }) {
  const t = useT();
  return (
    <DButton type="submit" form={form.formId} block icon={<Plus />} loading={form.pending}>
      {t('driver.onboarding.vehicle.submit')}
    </DButton>
  );
}
