/**
 * Ввод госномера — поле выглядит как настоящий казахстанский номер образца 2012 г.: белая пластина
 * с чёрной рамкой, слева флаг и «KZ», справа отдельное окошко кода региона. Водитель печатает как
 * привык: русские буквы сами становятся латинскими, пробелы не нужны — цифры региона сами встают
 * в правое окошко. Под пластиной сразу видно, верен ли формат.
 *
 * Как и код из SMS, это одно настоящее поле (прозрачное, поверх пластины): так работают вставка,
 * «Стереть» и клавиатура телефона; пластина — только отображение.
 */
import { CircleAlert, CircleCheck } from 'lucide-react';
import { useId, useRef, useState } from 'react';
import { useT } from '@/lib/i18n';
import { cn } from '@/ui';
import { splitPlateInput } from '../lib/plateInput';
import { plateInputState } from '../model/inputMasks';
import { KzFlag } from '../ui';

export interface PlateInputProps {
  value: string;
  onChange: (value: string) => void;
  /** Показать ошибку формата, даже если номер ещё можно дописать (после попытки отправки). */
  showErrors?: boolean;
  autoFocus?: boolean;
}

/** Мигающий курсор внутри пластины. */
function Caret() {
  return <span aria-hidden="true" className="drv-caret ml-0.5 inline-block h-[0.9em] w-[3px] translate-y-[0.08em] rounded-full bg-primary" />;
}

export function PlateInput({ value, onChange, showErrors = false, autoFocus = false }: PlateInputProps) {
  const t = useT();
  const id = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const [focused, setFocused] = useState(false);
  const state = plateInputState(value);
  const parts = splitPlateInput(state.value);
  const invalid = state.status === 'invalid' || (showErrors && state.status !== 'valid');
  const messageId = `${id}-message`;
  const empty = state.value === '';

  let message: string;
  if (state.status === 'valid') message = t('driver.onboarding.vehicle.plateOk');
  else if (invalid) message = t('driver.onboarding.vehicle.plateInvalid');
  else message = t('driver.onboarding.vehicle.plateHint');

  const caretInRegion = focused && parts.regionStarted;
  const caretInMain = focused && !parts.regionStarted;

  return (
    <div className="flex flex-col gap-2">
      <label htmlFor={id} className="d-caption font-semibold">
        {t('driver.onboarding.vehicle.plateLabel')}
      </label>
      <div
        className={cn(
          'relative flex h-[76px] w-full max-w-[22rem] items-stretch overflow-hidden rounded-[12px] border-[3px] bg-white text-[#101828] transition-shadow',
          invalid ? 'border-danger' : 'border-[#101828]',
          focused && !invalid && 'shadow-[0_0_0_4px_var(--color-primary-soft)]',
        )}
      >
        {/* Флаг и «KZ» — как на пластине. */}
        <span aria-hidden="true" className="flex w-14 shrink-0 flex-col items-center justify-center gap-1 pl-1">
          <KzFlag className="h-[18px] w-9 rounded-[2px]" />
          <span className="text-[13px] font-extrabold leading-none tracking-wide text-[#0077A3]">KZ</span>
        </span>
        <span
          aria-hidden="true"
          className="flex min-w-0 flex-1 items-center justify-center whitespace-pre font-mono text-[2.125rem] font-bold uppercase leading-none tracking-[0.04em]"
        >
          {/* Пусто — курсор в начале, перед подсказкой; иначе — после набранного. */}
          {empty && caretInMain && <Caret />}
          {empty ? <span className="text-[#c5cbd3]">{t('driver.onboarding.vehicle.platePlaceholderMain')}</span> : parts.main}
          {!empty && caretInMain && <Caret />}
        </span>
        <span
          aria-hidden="true"
          className="flex w-[4.25rem] shrink-0 items-center justify-center border-l-[3px] border-[#101828] font-mono text-[2rem] font-bold leading-none"
        >
          {parts.region === '' ? <span className="text-[#c5cbd3]">{parts.hasRegion ? '02' : ''}</span> : parts.region}
          {caretInRegion && <Caret />}
        </span>
        <input
          ref={inputRef}
          id={id}
          value={state.value}
          onChange={(event) => onChange(plateInputState(event.target.value).value)}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          autoFocus={autoFocus}
          autoComplete="off"
          autoCapitalize="characters"
          autoCorrect="off"
          spellCheck={false}
          inputMode="text"
          enterKeyHint="done"
          aria-invalid={invalid || undefined}
          aria-describedby={messageId}
          className="absolute inset-0 h-full w-full cursor-text bg-transparent text-transparent caret-transparent opacity-0 outline-none [font-size:16px]"
        />
      </div>
      <p
        id={messageId}
        aria-live="polite"
        className={cn(
          'd-caption flex items-center gap-1.5 font-medium',
          state.status === 'valid' ? 'text-success-ink' : invalid ? 'text-danger-ink' : 'text-ink-muted',
        )}
      >
        {state.status === 'valid' && <CircleCheck aria-hidden="true" className="size-4 shrink-0" />}
        {invalid && <CircleAlert aria-hidden="true" className="size-4 shrink-0" />}
        {message}
      </p>
    </div>
  );
}
