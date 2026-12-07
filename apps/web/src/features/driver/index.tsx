/**
 * Приложение водителя (PWA) на /driver/*. Смонтировано внутри AuthScope 'driver' + RealtimeProvider
 * + div.driver-root — см. App.tsx. Оформление (светлая тема, кегли, токены) — driver.css.
 *
 * Первый вход — по шагам, по одной мысли на экран: язык → телефон → код из SMS → имя → машина →
 * согласие на геолокацию → запись на окно. Дальше — приложение с тремя разделами (DriverShell).
 * Ни один шаг не ждёт сети без нужды: без связи открывается последний сохранённый рейс.
 * Всплывающие уведомления — свои (под шапкой, уходят свайпом) на всех экранах, включая вход.
 */
import { useEffect } from 'react';
import { useNavigate } from 'react-router';
import { useAuth } from '@/lib/auth';
import { useT } from '@/lib/i18n';
import './driver.css';
import { DriverShell } from './DriverShell';
import { isPresenterMode } from './lib/presenter';
import { capturePwaInstall } from './lib/pwaInstall';
import { useCurrentVisit } from './hooks/useCurrentVisit';
import { useDriverProfile } from './hooks/useDriverProfile';
import { useDriverTheme } from './hooks/useDriverTheme';
import { useVehicles } from './hooks/useVehicles';
import { unlockAudio } from './lib/alertSound';
import { driverPaths } from './routes';
import { AuthFlow } from './screens/onboarding/AuthFlow';
import { GpsConsentStep } from './screens/onboarding/GpsConsentStep';
import { LanguageScreen } from './screens/onboarding/LanguageScreen';
import { NameStep } from './screens/onboarding/NameStep';
import { VehicleStep } from './screens/onboarding/VehicleStep';
import { DriverToasts } from './shell/DriverToasts';
import { usePrefs } from './storage/prefs';
import { DriverLoading } from './ui';

// Событие «можно установить приложение» приходит один раз и рано — ловим его сразу при загрузке.
capturePwaInstall();
// ?demo=1 — режим ведущего показа: читаем, пока адрес ещё не сменился (lib/presenter).
isPresenterMode();

/** Звук разрешён только после касания страницы — «разогреваем» его при первом же касании. */
function useAudioUnlockOnTouch(): void {
  useEffect(() => {
    window.addEventListener('pointerdown', unlockAudio, { once: true, passive: true });
    return () => window.removeEventListener('pointerdown', unlockAudio);
  }, []);
}

/**
 * Вошёл: дозаполняем то, без чего рейс не записать (имя, машина, решение о геолокации).
 * Без связи не блокируем: если профиль или машины не загрузились — пускаем к сохранённому рейсу.
 */
function SignedIn() {
  const t = useT();
  const navigate = useNavigate();
  const profile = useDriverProfile();
  const vehicles = useVehicles();
  const current = useCurrentVisit();
  const needsName = usePrefs((prefs) => prefs.needsName);
  const gpsConsent = usePrefs((prefs) => prefs.gpsConsent);

  const nameMissing = needsName || profile.data?.name.trim() === '';
  if (nameMissing) return <NameStep />;
  if (vehicles.data?.length === 0) return <VehicleStep />;
  if (vehicles.isPending && current.data === undefined) return <DriverLoading label={t('common.state.loading')} />;
  if (gpsConsent === null) {
    // После первого входа — сразу к записи: это то, ради чего водитель открыл приложение.
    const afterOnboarding = () =>
      navigate(current.data?.visit ? driverPaths.home : driverPaths.book(), { replace: true });
    return <GpsConsentStep onDone={afterOnboarding} />;
  }
  return <DriverShell />;
}

function DriverScreens() {
  const langChosen = usePrefs((prefs) => prefs.langChosen);
  const { token } = useAuth();
  if (!langChosen) return <LanguageScreen />;
  if (token === null) return <AuthFlow />;
  return <SignedIn />;
}

export default function DriverApp() {
  useDriverTheme();
  useAudioUnlockOnTouch();
  return (
    <>
      <DriverScreens />
      <DriverToasts />
    </>
  );
}
