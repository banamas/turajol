/**
 * «Если камера не прочитала» — резерв, когда номер грязный или темно, а QR не отсканировать:
 * охранник вводит номер или код пропуска, который водитель назвал из приложения или SMS (PRODUCT.md G-04).
 */
import { normalizePlate } from '@tz/shared';
import { KeyRound, Keyboard, Search } from 'lucide-react';
import { useState, type FormEvent, type ReactNode } from 'react';
import { useT } from '@/lib/i18n';
import { Button, Card, CardHeader, TextField } from '@/ui';
import type { GateActions } from './useGate';

interface InlineFormProps {
  label: string;
  hint: string;
  value: string;
  onChange: (value: string) => void;
  submitLabel: string;
  submitIcon?: ReactNode;
  canSubmit: boolean;
  loading: boolean;
  onSubmit: () => void;
  leading?: ReactNode;
}

function InlineForm({
  label,
  hint,
  value,
  onChange,
  submitLabel,
  submitIcon,
  canSubmit,
  loading,
  onSubmit,
  leading,
}: InlineFormProps) {
  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (canSubmit) onSubmit();
  };
  return (
    <form onSubmit={handleSubmit} className="flex flex-col gap-1.5">
      <div className="flex items-end gap-2">
        <TextField
          className="min-w-0 flex-1"
          label={label}
          value={value}
          onChange={(event) => onChange(event.target.value)}
          autoComplete="off"
          maxLength={64}
          leading={leading}
        />
        <Button type="submit" icon={submitIcon} loading={loading} disabled={!canSubmit}>
          {submitLabel}
        </Button>
      </div>
      <p className="text-xs text-ink-subtle">{hint}</p>
    </form>
  );
}

export function ManualEntryCard({ actions }: { actions: GateActions }) {
  const t = useT();
  const [plate, setPlate] = useState('');
  const [passCode, setPassCode] = useState('');
  const normalizedPlate = normalizePlate(plate);

  return (
    <Card as="section" aria-labelledby="gate-manual-title">
      <CardHeader
        icon={<Keyboard aria-hidden="true" />}
        title={<span id="gate-manual-title">{t('gate.manual.title')}</span>}
      />
      <div className="flex flex-col gap-4">
        <InlineForm
          label={t('gate.manual.plate')}
          hint={t('gate.manual.plateHint')}
          value={plate}
          onChange={(value) => setPlate(value.toUpperCase())}
          submitLabel={t('gate.manual.sendPlate')}
          submitIcon={<Search aria-hidden="true" />}
          canSubmit={normalizedPlate.length >= 4}
          loading={actions.sendPlate.isPending && actions.sendPlate.variables?.source === 'manual'}
          onSubmit={() =>
            actions.sendPlate.mutate(
              { raw: normalizedPlate, confidence: 1, source: 'manual' },
              { onSuccess: () => setPlate('') },
            )
          }
        />
        <InlineForm
          label={t('gate.manual.pass')}
          hint={t('gate.manual.passHint')}
          value={passCode}
          onChange={setPassCode}
          submitLabel={t('gate.manual.sendPass')}
          canSubmit={passCode.trim().length >= 4}
          loading={actions.sendPass.isPending}
          onSubmit={() => actions.sendPass.mutate(passCode.trim(), { onSuccess: () => setPassCode('') })}
          leading={<KeyRound />}
        />
      </div>
    </Card>
  );
}
