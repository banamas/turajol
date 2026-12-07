/**
 * Настройки планирования: режим ИИ (простыми словами, что он делает сам, а что — только предлагает),
 * льгота, вместимость окна, порог риска опоздания, за сколько вызывать со стоянки.
 */
import { AI_MODES, type AiMode, type SettingsDTO } from '@tz/shared';
import { Bot, BotOff, CircleCheck, Hand, ShieldCheck, Sparkles, type LucideIcon } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { useBootstrap } from '@/lib/bootstrap';
import { useT, type TKey } from '@/lib/i18n';
import { Button, cn, Modal, TextField } from '@/ui';
import { useSettingsPatch, type SettingsPatch } from '../data/actions';

const MODE_ICON: Readonly<Record<AiMode, LucideIcon>> = {
  suggest: Hand,
  auto_safe: ShieldCheck,
  auto: Bot,
  off: BotOff,
};

type NumberKey = 'graceMin' | 'slotCapacity' | 'pLatePct' | 'callAheadMin';

interface NumberSpec {
  label: TKey;
  hint: TKey;
  min: number;
  max: number;
}

/** Разумные пределы, чтобы опечатка не остановила завод (вместимость 0 или льгота 600 мин). */
const NUMBER_FIELDS: Readonly<Record<NumberKey, NumberSpec>> = {
  graceMin: { label: 'dispatcher.settings.grace', hint: 'dispatcher.settings.graceHint', min: 0, max: 60 },
  slotCapacity: { label: 'dispatcher.settings.slotCapacity', hint: 'dispatcher.settings.slotCapacityHint', min: 1, max: 40 },
  pLatePct: { label: 'dispatcher.settings.pLate', hint: 'dispatcher.settings.pLateHint', min: 50, max: 99 },
  callAheadMin: { label: 'dispatcher.settings.callAhead', hint: 'dispatcher.settings.callAheadHint', min: 0, max: 120 },
};

const NUMBER_ORDER: readonly NumberKey[] = ['graceMin', 'slotCapacity', 'pLatePct', 'callAheadMin'];

type Draft = { aiMode: AiMode } & Record<NumberKey, string>;

function draftFrom(settings: SettingsDTO): Draft {
  return {
    aiMode: settings.aiMode,
    graceMin: String(settings.graceMin),
    slotCapacity: String(settings.slotCapacity),
    pLatePct: String(Math.round(settings.pLateThreshold * 100)),
    callAheadMin: String(settings.callAheadMin),
  };
}

function parseInRange(text: string, spec: NumberSpec): number | null {
  const value = Number(text.trim());
  return Number.isInteger(value) && value >= spec.min && value <= spec.max ? value : null;
}

function parseNumbers(draft: Draft): Record<NumberKey, number> | null {
  const graceMin = parseInRange(draft.graceMin, NUMBER_FIELDS.graceMin);
  const slotCapacity = parseInRange(draft.slotCapacity, NUMBER_FIELDS.slotCapacity);
  const pLatePct = parseInRange(draft.pLatePct, NUMBER_FIELDS.pLatePct);
  const callAheadMin = parseInRange(draft.callAheadMin, NUMBER_FIELDS.callAheadMin);
  if (graceMin === null || slotCapacity === null || pLatePct === null || callAheadMin === null) return null;
  return { graceMin, slotCapacity, pLatePct, callAheadMin };
}

/** Только изменённые поля — чтобы не перетереть то, что параллельно поменял кто-то ещё. */
function patchFrom(draft: Draft, settings: SettingsDTO): SettingsPatch | null {
  const values = parseNumbers(draft);
  if (!values) return null;
  const patch: SettingsPatch = {};
  if (draft.aiMode !== settings.aiMode) patch.aiMode = draft.aiMode;
  if (values.graceMin !== settings.graceMin) patch.graceMin = values.graceMin;
  if (values.slotCapacity !== settings.slotCapacity) patch.slotCapacity = values.slotCapacity;
  if (values.callAheadMin !== settings.callAheadMin) patch.callAheadMin = values.callAheadMin;
  if (values.pLatePct !== Math.round(settings.pLateThreshold * 100)) patch.pLateThreshold = values.pLatePct / 100;
  return patch;
}

function ModeOption({ mode, selected, onSelect, name }: { mode: AiMode; selected: boolean; onSelect: () => void; name: string }) {
  const t = useT();
  const Icon = MODE_ICON[mode];
  return (
    <label
      className={cn(
        'flex cursor-pointer gap-3 rounded-2xl border p-3 transition-colors',
        selected ? 'border-primary bg-primary-soft shadow-[inset_0_0_0_1px_var(--color-primary)]' : 'border-line hover:bg-surface-2',
      )}
    >
      <input type="radio" name={name} className="sr-only" checked={selected} onChange={onSelect} />
      <span className={cn('grid size-10 shrink-0 place-items-center rounded-xl', selected ? 'bg-primary text-white' : 'bg-surface-2 text-ink-muted')}>
        <Icon aria-hidden="true" className="size-5" />
      </span>
      <span className="flex min-w-0 flex-col gap-0.5">
        <span className="flex items-center gap-1.5 font-bold text-ink">
          {t(`dispatcher.settings.modes.${mode}.label`)}
          {selected && <CircleCheck aria-hidden="true" className="size-4 text-primary" />}
        </span>
        <span className="text-sm text-ink-muted">{t(`dispatcher.settings.modes.${mode}.description`)}</span>
      </span>
    </label>
  );
}

export interface SettingsModalProps {
  open: boolean;
  onClose: () => void;
}

/** Окно открывается с текущими настройками; черновик живёт, пока окно открыто. */
export function SettingsModal({ open, onClose }: SettingsModalProps) {
  if (!open) return null;
  return <SettingsForm onClose={onClose} />;
}

function SettingsForm({ onClose }: { onClose: () => void }) {
  const t = useT();
  const { settings } = useBootstrap();
  const save = useSettingsPatch();
  const [draft, setDraft] = useState<Draft>(() => draftFrom(settings));
  const [submitted, setSubmitted] = useState(false);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    setSubmitted(true);
    const patch = patchFrom(draft, settings);
    if (!patch) return;
    if (Object.keys(patch).length === 0) {
      onClose();
      return;
    }
    save.mutate(patch, { onSuccess: onClose });
  };

  return (
    <Modal
      open
      onClose={onClose}
      size="lg"
      title={t('dispatcher.settings.title')}
      description={t('dispatcher.settings.description')}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            {t('common.actions.cancel')}
          </Button>
          <Button type="submit" form="tz-settings" loading={save.isPending}>
            {t('common.actions.save')}
          </Button>
        </>
      }
    >
      <form id="tz-settings" noValidate onSubmit={submit} className="flex flex-col gap-5 pb-2">
        <fieldset className="flex flex-col gap-2">
          <legend className="mb-2 text-sm font-semibold text-ink">{t('dispatcher.settings.aiMode')}</legend>
          <div className="grid gap-2 sm:grid-cols-2">
            {AI_MODES.map((mode) => (
              <ModeOption
                key={mode}
                mode={mode}
                name="tz-ai-mode"
                selected={draft.aiMode === mode}
                onSelect={() => setDraft((current) => ({ ...current, aiMode: mode }))}
              />
            ))}
          </div>
          <p className="flex items-center gap-2 text-sm text-ink-muted">
            <Sparkles aria-hidden="true" className="size-4 shrink-0 text-amber-ink" />
            {t('dispatcher.settings.always')}
          </p>
        </fieldset>
        <div className="grid gap-4 sm:grid-cols-2">
          {NUMBER_ORDER.map((key) => {
            const spec = NUMBER_FIELDS[key];
            const invalid = submitted && parseInRange(draft[key], spec) === null;
            return (
              <TextField
                key={key}
                label={t(spec.label)}
                hint={t(spec.hint)}
                type="number"
                inputMode="numeric"
                min={spec.min}
                max={spec.max}
                value={draft[key]}
                error={invalid ? t('dispatcher.settings.invalid', { min: spec.min, max: spec.max }) : null}
                onChange={(event) => setDraft((current) => ({ ...current, [key]: event.target.value }))}
              />
            );
          })}
        </div>
      </form>
    </Modal>
  );
}
