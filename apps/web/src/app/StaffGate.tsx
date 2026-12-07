import { endpoints, type ResOf } from '@tz/shared';
import { useMutation } from '@tanstack/react-query';
import { KeyRound } from 'lucide-react';
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { api, type ApiError } from '@/lib/api';
import { isStaffAudience, useAuth, type StaffAudience } from '@/lib/auth';
import { useBootstrap } from '@/lib/bootstrap';
import { useErrorMessage } from '@/lib/errors';
import { useT } from '@/lib/i18n';
import { Button, Card, LangSwitch, LogoMark, Splash, TextField, Wordmark } from '@/ui';

type StaffLogin = ResOf<typeof endpoints.authStaff>;

/** Коды, которые для формы PIN означают одно: «PIN не подошёл». */
const WRONG_PIN_CODES = new Set(['unauthorized', 'forbidden', 'invalid_code', 'validation']);

function StaffSignIn({ audience }: { audience: StaffAudience }) {
  const t = useT();
  const describeError = useErrorMessage();
  const { settings } = useBootstrap();
  const { signIn } = useAuth();
  const [pin, setPin] = useState('');
  const roleName = t(`common.roles.${audience}`);

  const login = useMutation<StaffLogin, ApiError, string | undefined>({
    mutationFn: (pinValue) => api(endpoints.authStaff, { body: { role: audience, pin: pinValue } }),
    onSuccess: ({ token, user }) => signIn(token, user),
  });
  const { mutate } = login;

  // Демо-режим или PIN отключён на сервере (STAFF_PIN=false): вход по роли без формы.
  // Пульт модели завода (администратор) при STAFF_PIN=false всё равно под PIN.
  const noPin = settings.demoMode || (settings.staffPinRequired === false && audience !== 'admin');
  const autoLoginStarted = useRef(false);
  useEffect(() => {
    if (!noPin || autoLoginStarted.current) return;
    autoLoginStarted.current = true;
    mutate(undefined);
  }, [noPin, mutate]);

  if (noPin && !login.isError) {
    return <Splash message={t('common.auth.autoLogin', { role: roleName })} />;
  }

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (pin.trim()) login.mutate(pin.trim());
  };
  const error = login.error
    ? WRONG_PIN_CODES.has(login.error.code)
      ? t('common.errors.invalid_code')
      : describeError(login.error)
    : null;

  return (
    <div className="grid min-h-dvh place-items-center bg-bg px-4 py-10">
      <Card padding="lg" className="w-full max-w-sm">
        <form onSubmit={handleSubmit} className="flex flex-col gap-5" noValidate>
          <div className="flex items-center justify-between">
            <span className="flex items-center gap-3">
              <LogoMark size={44} />
              <Wordmark className="text-lg text-ink" />
            </span>
            <LangSwitch />
          </div>
          <div>
            <h1 className="text-2xl font-extrabold">{t('common.auth.title', { role: roleName })}</h1>
            {settings.demoMode && <p className="mt-1 text-sm text-ink-muted">{t('common.auth.demoHint')}</p>}
          </div>
          <TextField
            label={t('common.auth.pinLabel')}
            hint={t('common.auth.pinHint')}
            error={error}
            type="password"
            inputMode="numeric"
            autoComplete="current-password"
            maxLength={12}
            autoFocus
            value={pin}
            onChange={(event) => setPin(event.target.value)}
            leading={<KeyRound />}
            size="lg"
          />
          <Button type="submit" size="lg" block loading={login.isPending} disabled={!pin.trim()}>
            {t('common.auth.submit')}
          </Button>
        </form>
      </Card>
    </div>
  );
}

/**
 * Пропускает к экрану персонала только с токеном: в демо-режиме входит сам (по роли без PIN),
 * иначе показывает форму PIN. Зону водителя пропускает как есть — у водителя свой вход по телефону.
 */
export function StaffGate({ children }: { children: ReactNode }) {
  const { audience, token } = useAuth();
  if (!isStaffAudience(audience) || token) return children;
  return <StaffSignIn audience={audience} />;
}
