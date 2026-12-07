/**
 * Вход по номеру телефона: без пароля и почты. «+7» уже стоит — водитель набирает только 10 цифр.
 * Иностранный номер тоже можно: водители из соседних стран не должны зависеть от казахстанской SIM
 * (из-за этого на границе появились платные посредники).
 */
import { endpoints, type ResOf } from '@tz/shared';
import { Globe, MessageSquare } from 'lucide-react';
import { useId, useState, type FormEvent } from 'react';
import { useErrorMessage } from '@/lib/errors';
import { useT } from '@/lib/i18n';
import { useApiMutation } from '@/lib/query';
import { formatForeignPhone, formatKzNational, phoneForSubmit } from '../../model/inputMasks';
import { prefsActions } from '../../storage/prefs';
import { DButton, KzFlag, TextInput } from '../../ui';
import { ONBOARDING_STEPS, OnboardingLayout } from './OnboardingLayout';

export type CodeRequest = ResOf<typeof endpoints.authRequestCode> & { phone: string };

export interface PhoneStepProps {
  /** Последний введённый номер — при возврате с шага кода. */
  initialPhone: { value: string; foreign: boolean };
  onCodeSent: (request: CodeRequest, input: { value: string; foreign: boolean }) => void;
}

export function PhoneStep({ initialPhone, onCodeSent }: PhoneStepProps) {
  const t = useT();
  const describeError = useErrorMessage();
  const formId = useId();
  const [value, setValue] = useState(initialPhone.value);
  const [foreign, setForeign] = useState(initialPhone.foreign);
  const [submitted, setSubmitted] = useState(false);
  const phone = phoneForSubmit(value, foreign);
  const request = useApiMutation((api, body: { phone: string }) => api(endpoints.authRequestCode, { body }), {
    errorToast: false,
  });

  const submit = (event: FormEvent) => {
    event.preventDefault();
    setSubmitted(true);
    if (phone === null) return;
    request.mutate(
      { phone },
      { onSuccess: (result) => onCodeSent({ ...result, phone }, { value, foreign }) },
    );
  };

  const toggleForeign = () => {
    setForeign((current) => !current);
    setValue('');
    setSubmitted(false);
  };

  const formatError =
    submitted && phone === null
      ? t(foreign ? 'driver.onboarding.phone.invalidForeign' : 'driver.onboarding.phone.invalid')
      : null;

  return (
    <OnboardingLayout
      title={t('driver.onboarding.phone.title')}
      lead={t('driver.onboarding.phone.lead')}
      step={{ current: 1, total: ONBOARDING_STEPS }}
      // Предыдущий шаг — выбор языка: «Назад» возвращает к нему.
      onBack={prefsActions.resetLanguage}
      footer={
        <DButton type="submit" form={formId} block icon={<MessageSquare />} loading={request.isPending}>
          {t('driver.onboarding.phone.submit')}
        </DButton>
      }
    >
      <form id={formId} onSubmit={submit} className="flex flex-col gap-3" noValidate>
        <TextInput
          label={t('driver.onboarding.phone.label')}
          type="tel"
          inputMode="tel"
          autoComplete="tel"
          autoFocus
          numeric
          leading={
            foreign ? undefined : (
              <span className="flex items-center gap-2 border-r border-line pr-3 text-ink">
                <KzFlag className="h-4 w-8 rounded-[2px]" />
                +7
              </span>
            )
          }
          placeholder={foreign ? '+996 555 123 456' : '701 123 45 67'}
          value={value}
          onChange={(event) =>
            setValue(foreign ? formatForeignPhone(event.target.value) : formatKzNational(event.target.value))
          }
          error={formatError ?? (request.isError ? describeError(request.error) : null)}
          hint={foreign ? t('driver.onboarding.phone.foreignHint') : undefined}
        />
        <DButton variant="link" size="regular" icon={<Globe />} onClick={toggleForeign} className="self-start">
          {foreign ? t('driver.onboarding.phone.domestic') : t('driver.onboarding.phone.foreign')}
        </DButton>
      </form>
    </OnboardingLayout>
  );
}
