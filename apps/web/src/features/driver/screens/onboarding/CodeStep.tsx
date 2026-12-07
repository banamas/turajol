/**
 * Код из SMS: четыре ячейки, автоподстановка кода из SMS (autocomplete="one-time-code", WebOTP на
 * Android), вход — сам, как только введены все цифры. Неверный код — ячейки встряхиваются и очищаются.
 * В демо SMS не уходит: код — на маленькой плашке «Демо», касание подставляет его.
 * Повторный код — не раньше чем через 60 с (так же ограничивает сервер).
 */
import { endpoints, type Lang } from '@tz/shared';
import { LogIn, PhoneCall, RotateCcw } from 'lucide-react';
import { useEffect, useId, useState } from 'react';
import { useAuth } from '@/lib/auth';
import { useErrorMessage } from '@/lib/errors';
import { useLang, useT } from '@/lib/i18n';
import { useApiMutation } from '@/lib/query';
import { useFormat } from '@/lib/useFormat';
import { useDispatcherHref } from '../../components/DispatcherCallButton';
import { haptic } from '../../lib/haptics';
import { prefsActions } from '../../storage/prefs';
import { DButton, DemoBadge, OtpInput, useWebOtp } from '../../ui';
import { ONBOARDING_STEPS, OnboardingLayout } from './OnboardingLayout';
import type { CodeRequest } from './PhoneStep';

const RESEND_AFTER_S = 60;
/** Ячеек кода: сервер присылает 4 цифры. */
const CODE_LENGTH = 4;

function useCountdown(seconds: number, restartKey: unknown): number {
  const [left, setLeft] = useState(seconds);
  useEffect(() => {
    setLeft(seconds);
    const timer = window.setInterval(() => setLeft((value) => Math.max(0, value - 1)), 1_000);
    return () => window.clearInterval(timer);
  }, [seconds, restartKey]);
  return left;
}

export interface CodeStepProps {
  request: CodeRequest;
  onResent: (request: CodeRequest) => void;
  onBack: () => void;
}

interface VerifyInput {
  phone: string;
  code: string;
  lang: Lang;
}

/** Плашка «Демо»: код показан прямо на экране, касание подставляет его в ячейки. */
function DemoCode({ code, onUse }: { code: string; onUse: () => void }) {
  const t = useT();
  return (
    <button
      type="button"
      onClick={onUse}
      className="drv-tap d-caption inline-flex min-h-12 items-center gap-2 self-start rounded-full bg-surface-2 py-1.5 pl-2 pr-4 font-medium text-ink hover:bg-surface-3"
    >
      <DemoBadge />
      <span className="d-num">{t('driver.onboarding.code.demoFill', { code })}</span>
    </button>
  );
}

export function CodeStep({ request, onResent, onBack }: CodeStepProps) {
  const t = useT();
  const f = useFormat();
  const { lang } = useLang();
  const { signIn } = useAuth();
  const describeError = useErrorMessage();
  const errorId = useId();
  const dispatcherHref = useDispatcherHref();
  const [code, setCode] = useState('');
  const [errorKey, setErrorKey] = useState(0);
  const resendIn = useCountdown(RESEND_AFTER_S, request);

  const verify = useApiMutation((api, body: VerifyInput) => api(endpoints.authVerify, { body }), {
    errorToast: false,
    onSuccess: ({ token, driver }) => {
      haptic('success');
      // Имя спросим следующим шагом, если водитель новый или имени у сервера нет.
      prefsActions.setNeedsName(request.isNew || driver.name.trim() === '');
      signIn(token);
    },
    onError: () => {
      haptic('error');
      setCode('');
      setErrorKey((key) => key + 1);
    },
  });
  const resend = useApiMutation((api, phone: string) => api(endpoints.authRequestCode, { body: { phone } }), {
    onSuccess: (result) => onResent({ ...result, phone: request.phone }),
  });

  const change = (value: string) => {
    if (verify.isError) verify.reset();
    setCode(value);
    if (value.length === CODE_LENGTH && !verify.isPending) verify.mutate({ phone: request.phone, code: value, lang });
  };

  useWebOtp(change, true);

  return (
    <OnboardingLayout
      title={t('driver.onboarding.code.title')}
      lead={
        <span>
          {t('driver.onboarding.code.sentTo', { phone: f.phone(request.phone) })}{' '}
          <button type="button" onClick={onBack} className="font-semibold text-primary-ink">
            {t('driver.onboarding.code.changePhone')}
          </button>
        </span>
      }
      onBack={onBack}
      step={{ current: 2, total: ONBOARDING_STEPS }}
      footer={
        <DButton
          block
          icon={<LogIn />}
          loading={verify.isPending}
          disabled={code.length < CODE_LENGTH}
          onClick={() => change(code)}
        >
          {t('driver.onboarding.code.submit')}
        </DButton>
      }
    >
      <div className="flex flex-col gap-3">
        <OtpInput
          length={CODE_LENGTH}
          value={code}
          onChange={change}
          label={t('driver.onboarding.code.label')}
          error={verify.isError}
          errorKey={errorKey}
          disabled={verify.isPending}
          autoFocus
          describedBy={verify.isError ? errorId : undefined}
        />
        {verify.isError && (
          <p id={errorId} role="alert" className="d-caption font-medium text-danger-ink">
            {describeError(verify.error)}
          </p>
        )}
        {request.demoCode !== null && <DemoCode code={request.demoCode} onUse={() => change(request.demoCode ?? '')} />}
      </div>
      <div className="flex flex-col items-start gap-1">
        {resendIn > 0 ? (
          <p className="d-caption d-num py-3 text-ink-muted">
            {t('driver.onboarding.code.resendIn', { seconds: String(resendIn) })}
          </p>
        ) : (
          <DButton
            variant="link"
            size="regular"
            icon={<RotateCcw />}
            loading={resend.isPending}
            onClick={() => resend.mutate(request.phone)}
          >
            {t('driver.onboarding.code.resend')}
          </DButton>
        )}
        <a href={dispatcherHref} className="drv-tap d-caption -mx-2 inline-flex min-h-12 items-center gap-2 px-2 font-semibold text-primary-ink">
          <PhoneCall aria-hidden="true" className="size-5" />
          {t('driver.onboarding.code.noSms')}
        </a>
      </div>
    </OnboardingLayout>
  );
}
