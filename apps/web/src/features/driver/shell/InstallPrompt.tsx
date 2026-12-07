/**
 * Небольшая подсказка «Установить приложение» — один раз, после первой записи: иконка на экране
 * телефона, запуск без адресной строки. На Android — системное окно установки, на iPhone — как это
 * сделать через «Поделиться». Если приложение уже установлено или браузер не умеет — не показываем.
 */
import { Download, Share, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useT } from '@/lib/i18n';
import { LogoMark } from '@/ui';
import { haptic } from '../lib/haptics';
import { promptInstall, useInstallState } from '../lib/pwaInstall';
import { prefsActions, usePrefs } from '../storage/prefs';
import { DButton } from '../ui';

export function InstallPrompt() {
  const t = useT();
  const state = useInstallState();
  const offered = usePrefs((prefs) => prefs.installOffered);
  // Решение «показать» фиксируем при первом показе: подсказка не исчезает, пока водитель на экране.
  const [visible, setVisible] = useState(false);
  const canOffer = !offered && (state === 'prompt' || state === 'ios');

  useEffect(() => {
    if (!canOffer) return;
    setVisible(true);
    prefsActions.markInstallOffered();
  }, [canOffer]);

  if (!visible || state === 'installed') return null;

  const install = async () => {
    haptic('tap');
    await promptInstall();
    setVisible(false);
  };

  return (
    <section
      aria-label={t('driver.install.title')}
      className="drv-enter-rise relative flex flex-col gap-3 rounded-2xl border border-line bg-surface p-4 shadow-[var(--d-shadow-card)]"
    >
      <button
        type="button"
        aria-label={t('driver.install.later')}
        onClick={() => setVisible(false)}
        className="absolute right-1 top-1 grid size-12 place-items-center rounded-full text-ink-subtle active:bg-surface-2"
      >
        <X aria-hidden="true" className="size-5" />
      </button>
      <div className="flex items-center gap-3 pr-10">
        <LogoMark size={44} className="rounded-[10px]" />
        <div className="min-w-0">
          <p className="d-heading">{t('driver.install.title')}</p>
          <p className="d-caption text-ink-muted">{t('driver.install.body')}</p>
        </div>
      </div>
      {state === 'prompt' ? (
        <div className="flex gap-2">
          <DButton size="regular" icon={<Download />} onClick={() => void install()} className="flex-1">
            {t('driver.install.action')}
          </DButton>
          <DButton size="regular" variant="secondary" onClick={() => setVisible(false)}>
            {t('driver.install.later')}
          </DButton>
        </div>
      ) : (
        <p className="d-caption flex flex-wrap items-center gap-1.5 rounded-xl bg-surface-2 px-3 py-2.5 text-ink">
          {t('driver.install.iosStep1')}
          <Share aria-hidden="true" className="size-4 text-primary-ink" />
          <span className="font-semibold">{t('driver.install.iosShare')}</span>
          {t('driver.install.iosStep2')}
        </p>
      )}
    </section>
  );
}
