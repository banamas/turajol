/**
 * Код из SMS — четыре отдельные ячейки, как в банковских приложениях. Под ячейками — одно настоящее
 * поле (прозрачное, поверх них): так работают автоподстановка кода из SMS (autocomplete="one-time-code"
 * на iPhone и Android), вставка всего кода сразу и «Стереть». Курсор сам переходит к следующей ячейке.
 */
import { useEffect, useRef, useState, type ClipboardEvent } from 'react';
import { cn } from '@/ui';

export interface OtpInputProps {
  length: number;
  value: string;
  onChange: (value: string) => void;
  /** Подпись для диктора («Код из SMS»). */
  label: string;
  /** Неверный код: красные ячейки и «встряска». Меняйте errorKey, чтобы встряхнуть снова. */
  error?: boolean;
  errorKey?: number;
  disabled?: boolean;
  autoFocus?: boolean;
  describedBy?: string;
}

export function OtpInput({ length, value, onChange, label, error = false, errorKey = 0, disabled = false, autoFocus = false, describedBy }: OtpInputProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [focused, setFocused] = useState(false);
  const digits = value.split('');
  const active = Math.min(value.length, length - 1);

  // Ошибка — вернуть фокус, чтобы сразу ввести заново.
  useEffect(() => {
    if (error) inputRef.current?.focus();
  }, [error, errorKey]);

  const accept = (raw: string) => onChange(raw.replace(/\D/g, '').slice(0, length));
  const onPaste = (event: ClipboardEvent<HTMLInputElement>) => {
    const pasted = event.clipboardData.getData('text');
    if (/\d/.test(pasted)) {
      event.preventDefault();
      accept(pasted);
    }
  };

  return (
    <div key={errorKey} className={cn('relative w-full max-w-[20rem]', error && 'drv-shake')}>
      <div aria-hidden="true" className="grid grid-cols-4 gap-3">
        {Array.from({ length }, (_, index) => {
          const digit = digits[index];
          const isActive = focused && !disabled && index === active && value.length < length;
          return (
            <span
              key={index}
              className={cn(
                'relative grid h-16 place-items-center rounded-xl border-2 bg-surface text-3xl font-semibold tabular-nums transition-colors',
                error
                  ? 'border-danger text-danger-ink'
                  : isActive
                    ? 'border-primary shadow-[0_0_0_3px_var(--color-primary-soft)]'
                    : digit
                      ? 'border-line-strong'
                      : 'border-line',
              )}
            >
              {digit ?? ''}
              {isActive && <span className="drv-caret absolute h-8 w-0.5 rounded-full bg-primary" />}
            </span>
          );
        })}
      </div>
      <input
        ref={inputRef}
        aria-label={label}
        aria-invalid={error || undefined}
        aria-describedby={describedBy}
        value={value}
        onChange={(event) => accept(event.target.value)}
        onPaste={onPaste}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        inputMode="numeric"
        autoComplete="one-time-code"
        pattern="[0-9]*"
        maxLength={length}
        disabled={disabled}
        autoFocus={autoFocus}
        className="absolute inset-0 h-full w-full cursor-text bg-transparent text-transparent caret-transparent opacity-0 outline-none [font-size:16px]"
      />
    </div>
  );
}

/** Минимальный тип WebOTP (в lib.dom его нет): navigator.credentials.get({ otp }) → { code }. */
interface OtpCredentialLike {
  code?: string;
}

/**
 * WebOTP (Chrome на Android): код из SMS подставляется сам, без копирования. Где не поддерживается —
 * ничего не делает. Запрос снимается, когда экран кода закрыт.
 */
export function useWebOtp(onCode: (code: string) => void, enabled: boolean): void {
  const handler = useRef(onCode);
  useEffect(() => {
    handler.current = onCode;
  }, [onCode]);
  useEffect(() => {
    if (!enabled || typeof window === 'undefined' || !('OTPCredential' in window)) return;
    const controller = new AbortController();
    const request = { otp: { transport: ['sms'] }, signal: controller.signal } as unknown as CredentialRequestOptions;
    navigator.credentials
      .get(request)
      .then((credential) => {
        const code = (credential as unknown as OtpCredentialLike | null)?.code;
        if (code) handler.current(code);
      })
      .catch(() => undefined);
    return () => controller.abort();
  }, [enabled]);
}
