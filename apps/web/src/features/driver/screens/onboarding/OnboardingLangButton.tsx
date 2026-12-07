/**
 * Смена языка на любом шаге первого входа. Водитель, по ошибке нажавший не тот язык на первом
 * экране, не должен проходить всю регистрацию на чужом языке, а профиль с переключателем
 * откроется только после записи. В шапке — короткий код языка, по нажатию — крупный выбор.
 * После входа язык сохраняем и в профиле на сервере: на нём приходят SMS.
 */
import { endpoints, type Lang } from '@tz/shared';
import { Languages } from 'lucide-react';
import { useState } from 'react';
import { useAuth } from '@/lib/auth';
import { LANG_OPTIONS, useLang, useT } from '@/lib/i18n';
import { useApiMutation } from '@/lib/query';
import { qk } from '@/lib/queryKeys';
import { cn } from '@/ui';
import { LanguageOptions } from '../../components/LanguageOptions';
import { DriverSheet } from '../../ui';

export function OnboardingLangButton({ className }: { className?: string }) {
  const t = useT();
  const { lang, setLang } = useLang();
  const { token } = useAuth();
  const [open, setOpen] = useState(false);
  const save = useApiMutation(
    (api, next: Lang) => api(endpoints.driverUpdateProfile, { body: { lang: next } }),
    { invalidate: [qk.me] },
  );
  const current = LANG_OPTIONS.find((option) => option.lang === lang);
  const title = t('driver.onboarding.language.change');

  const choose = (next: Lang) => {
    setLang(next);
    if (token !== null) save.mutate(next);
    setOpen(false);
  };

  return (
    <>
      <button
        type="button"
        aria-haspopup="dialog"
        aria-label={current ? `${title}: ${current.label}` : title}
        onClick={() => setOpen(true)}
        className={cn(
          'd-caption relative inline-flex h-10 items-center gap-1.5 rounded-[10px] px-2.5 font-semibold text-ink',
          "transition-colors hover:bg-surface-2 before:absolute before:inset-x-0 before:-inset-y-1 before:content-['']",
          className,
        )}
      >
        <Languages aria-hidden="true" className="size-5 text-ink-muted" />
        {current?.short}
      </button>
      <DriverSheet open={open} onClose={() => setOpen(false)} title={title}>
        <div className="pb-2">
          <LanguageOptions value={lang} label={t('driver.profile.language')} onChoose={choose} />
        </div>
      </DriverSheet>
    </>
  );
}
