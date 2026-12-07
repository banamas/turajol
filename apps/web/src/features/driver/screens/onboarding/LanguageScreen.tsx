/**
 * Первый экран — выбор языка: знак приложения, «Выберите язык» сразу на трёх языках (водитель ещё
 * ничего не выбрал) и три крупные кнопки «Қазақша / Русский / English». Под каждым языком —
 * «бесплатно» на этом же языке. Светлый, как и всё приложение. Казахский — только кириллица.
 */
import { LANGS, type Lang } from '@tz/shared';
import { ChevronRight } from 'lucide-react';
import { LANG_OPTIONS, translate, useLang } from '@/lib/i18n';
import { LogoMark, Wordmark } from '@/ui';
import { haptic } from '../../lib/haptics';
import { prefsActions } from '../../storage/prefs';

export function LanguageScreen() {
  const { setLang } = useLang();
  const choose = (lang: Lang) => {
    haptic('tap');
    setLang(lang);
    prefsActions.chooseLanguage();
  };

  return (
    <div className="flex min-h-dvh flex-col bg-surface pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)]">
      <main className="drv-enter-rise mx-auto flex w-full max-w-xl flex-1 flex-col px-5 pb-6 pt-12">
        <div className="flex flex-col items-start gap-4">
          <LogoMark size={64} className="rounded-[14px]" />
          <Wordmark className="text-[1.75rem] text-ink" />
        </div>
        <div className="mt-8 flex flex-col gap-0.5">
          {LANGS.map((lang, index) => (
            <p key={lang} lang={lang} className={index === 0 ? 'd-title' : 'd-body text-ink-muted'}>
              {translate(lang, 'driver.onboarding.language.title')}
            </p>
          ))}
        </div>
        <div role="group" aria-label={translate('ru', 'driver.onboarding.language.title')} className="mt-auto flex flex-col gap-3 pt-8">
          {LANG_OPTIONS.map((option) => (
            <button
              key={option.lang}
              type="button"
              lang={option.lang}
              onClick={() => choose(option.lang)}
              className="drv-tap flex min-h-16 items-center gap-3 rounded-2xl border border-line-strong bg-surface px-5 py-3 text-left hover:bg-surface-2 active:bg-surface-3"
            >
              <span className="flex min-w-0 flex-1 flex-col">
                <span className="text-xl font-semibold leading-7">{option.label}</span>
                <span className="d-caption text-ink-muted">{translate(option.lang, 'driver.common.free')}</span>
              </span>
              <ChevronRight aria-hidden="true" className="size-6 shrink-0 text-ink-subtle" />
            </button>
          ))}
        </div>
      </main>
    </div>
  );
}
