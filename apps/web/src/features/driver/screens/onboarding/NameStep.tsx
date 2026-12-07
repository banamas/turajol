import { endpoints } from '@tz/shared';
import { ArrowRight } from 'lucide-react';
import { useId, useState, type FormEvent } from 'react';
import { useErrorMessage } from '@/lib/errors';
import { useLang, useT } from '@/lib/i18n';
import { useApiMutation } from '@/lib/query';
import { qk } from '@/lib/queryKeys';
import { prefsActions } from '../../storage/prefs';
import { DButton, TextInput } from '../../ui';
import { ONBOARDING_STEPS, OnboardingLayout } from './OnboardingLayout';

const MAX_NAME = 80;

/** Имя — чтобы диспетчер обратился по-человечески, а не «машина 245». Одно поле, больше ничего. */
export function NameStep() {
  const t = useT();
  const { lang } = useLang();
  const describeError = useErrorMessage();
  const formId = useId();
  const [name, setName] = useState('');
  const save = useApiMutation(
    (api, value: string) => api(endpoints.driverUpdateProfile, { body: { name: value, lang } }),
    {
      invalidate: [qk.me],
      errorToast: false,
      onSuccess: () => prefsActions.setNeedsName(false),
    },
  );
  const trimmed = name.trim();

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (trimmed) save.mutate(trimmed);
  };

  return (
    <OnboardingLayout
      title={t('driver.onboarding.name.title')}
      lead={t('driver.onboarding.name.lead')}
      step={{ current: 3, total: ONBOARDING_STEPS }}
      footer={
        <DButton
          type="submit"
          form={formId}
          block
          iconRight={<ArrowRight />}
          disabled={!trimmed}
          loading={save.isPending}
        >
          {t('driver.onboarding.name.submit')}
        </DButton>
      }
    >
      <form id={formId} onSubmit={submit} noValidate>
        <TextInput
          label={t('driver.onboarding.name.label')}
          autoComplete="given-name"
          autoCapitalize="words"
          autoFocus
          maxLength={MAX_NAME}
          placeholder={t('driver.onboarding.name.placeholder')}
          value={name}
          onChange={(event) => setName(event.target.value)}
          error={save.isError ? describeError(save.error) : null}
        />
      </form>
    </OnboardingLayout>
  );
}
