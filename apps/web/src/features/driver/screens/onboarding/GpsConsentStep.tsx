/**
 * Согласие на геолокацию — одной строкой: когда работает (только в рейсе). Подробности (когда
 * включается и выключается, что без неё всё работает) — по «Подробнее», а не тремя абзацами.
 */
import { CalendarClock, ChevronDown, LocateFixed, MapPinOff, ShieldCheck, type LucideIcon } from 'lucide-react';
import { useId, useState } from 'react';
import { useBootstrap } from '@/lib/bootstrap';
import { useT, type TKey } from '@/lib/i18n';
import { useClock } from '@/lib/store';
import { cn } from '@/ui';
import { isGeolocationAvailable } from '../../lib/motion';
import { isPresenterMode } from '../../lib/presenter';
import { tidy } from '../../lib/typography';
import { prefsActions, usePrefs } from '../../storage/prefs';
import { DButton, DemoNote, Note } from '../../ui';
import { ONBOARDING_STEPS, OnboardingLayout } from './OnboardingLayout';

const POINTS: ReadonlyArray<{ icon: LucideIcon; text: TKey }> = [
  { icon: CalendarClock, text: 'driver.onboarding.gps.when' },
  { icon: MapPinOff, text: 'driver.onboarding.gps.never' },
  { icon: ShieldCheck, text: 'driver.onboarding.gps.optional' },
];

/** Спросить разрешение у браузера сразу, пока водитель видит объяснение, а не в момент выезда. */
function requestBrowserPermission(): void {
  navigator.geolocation.getCurrentPosition(
    () => undefined,
    // Отказ в настройках телефона покажем в профиле (статус «Запрещена в настройках телефона»).
    () => undefined,
    { enableHighAccuracy: false, timeout: 20_000, maximumAge: 60_000 },
  );
}

/** Иллюстрация: точка на карте с «волнами» — без текста. */
function LocationArt() {
  return (
    <div aria-hidden="true" className="relative mx-auto my-2 grid size-40 place-items-center">
      <span className="absolute inset-0 rounded-full bg-primary-soft" />
      <span className="absolute inset-6 rounded-full bg-primary-soft opacity-80 ring-1 ring-primary/20" />
      <span className="drv-pop relative grid size-16 place-items-center rounded-full bg-primary text-[color:var(--d-on-primary)] shadow-[var(--shadow-raised)]">
        <LocateFixed className="size-8" />
      </span>
    </div>
  );
}

export function GpsConsentStep({ onDone }: { onDone: () => void }) {
  const t = useT();
  const detailsId = useId();
  const { settings } = useBootstrap();
  const demo = useClock()?.dto.demo ?? settings.demoMode;
  const virtualGps = usePrefs((prefs) => prefs.virtualGps);
  const [open, setOpen] = useState(false);
  const simulated = demo && virtualGps;
  const available = isGeolocationAvailable();

  const allow = () => {
    prefsActions.setGpsConsent('granted');
    if (available && !simulated) requestBrowserPermission();
    onDone();
  };
  const skip = () => {
    prefsActions.setGpsConsent('denied');
    onDone();
  };

  return (
    <OnboardingLayout
      title={t('driver.onboarding.gps.title')}
      lead={t('driver.onboarding.gps.lead')}
      step={{ current: ONBOARDING_STEPS, total: ONBOARDING_STEPS }}
      footer={
        <>
          <DButton block icon={<LocateFixed />} onClick={allow}>
            {t('driver.onboarding.gps.allow')}
          </DButton>
          <DButton block size="regular" variant="link" onClick={skip}>
            {t('driver.onboarding.gps.skip')}
          </DButton>
        </>
      }
    >
      <LocationArt />
      <div className="flex flex-col items-start">
        <DButton
          variant="link"
          size="regular"
          aria-expanded={open}
          aria-controls={detailsId}
          iconRight={<ChevronDown className={cn('transition-transform', open && 'rotate-180')} />}
          onClick={() => setOpen((value) => !value)}
        >
          {t('driver.onboarding.gps.more')}
        </DButton>
        {open && (
          <ul id={detailsId} className="drv-enter-fade flex flex-col gap-3 pt-1">
            {POINTS.map(({ icon: Icon, text }) => (
              <li key={text} className="flex gap-3">
                <Icon aria-hidden="true" className="mt-0.5 size-5 shrink-0 text-ink-muted" />
                <span className="text-ink-muted">{tidy(t(text))}</span>
              </li>
            ))}
          </ul>
        )}
      </div>
      {/* Пометка «демо» про виртуальный GPS — только ведущему показа (lib/presenter), водитель её не видит. */}
      {simulated && isPresenterMode() && <DemoNote>{t('driver.onboarding.gps.virtual')}</DemoNote>}
      {!simulated && !available && <Note className="px-1">{t('driver.onboarding.gps.unsupported')}</Note>}
    </OnboardingLayout>
  );
}
