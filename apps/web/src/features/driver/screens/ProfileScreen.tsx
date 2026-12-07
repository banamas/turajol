/**
 * Профиль — как «Настройки» в телефоне: карточка водителя (имя, телефон, свои показатели одной
 * строкой — без публичных рейтингов), затем группы строк: машины; язык, оформление, уведомления,
 * геолокация; помощь (диспетчер, пропуск); выход. Значения справа серым, выбор — в шторке снизу.
 */
import { endpoints, isFinalStatus, isPreGateStatus, type DriverDTO, type Lang } from '@tz/shared';
import {
  Bell,
  Gauge,
  Languages,
  LogOut,
  Moon,
  Palette,
  PhoneCall,
  Plus,
  QrCode,
  Sun,
  type LucideIcon,
} from 'lucide-react';
import { useState } from 'react';
import { useBootstrap } from '@/lib/bootstrap';
import { LANG_OPTIONS, useLang, useT, type TFunction, type TKey } from '@/lib/i18n';
import { useApiMutation } from '@/lib/query';
import { qk } from '@/lib/queryKeys';
import { useClock, usePlantNow } from '@/lib/store';
import { useFormat } from '@/lib/useFormat';
import { PlateBadge } from '@/ui';
import { useDispatcherHref } from '../components/DispatcherCallButton';
import { LanguageOptions } from '../components/LanguageOptions';
import { ScreenLayout } from '../components/ScreenLayout';
import { TruckSilhouette } from '../components/TruckSilhouette';
import { useCurrentVisit } from '../hooks/useCurrentVisit';
import { drivingActions } from '../hooks/useDrivingMode';
import { useDriverProfile } from '../hooks/useDriverProfile';
import { useDriverSignOut } from '../hooks/useDriverSignOut';
import { useUnreadCount } from '../hooks/useNotifications';
import { useVehicles } from '../hooks/useVehicles';
import { haptic } from '../lib/haptics';
import { isPresenterMode } from '../lib/presenter';
import { useMotion, type GpsStatus } from '../lib/motion';
import { isWithinGpsWindow } from '../model/schedule';
import { driverPaths } from '../routes';
import { prefsActions, usePrefs, type DriverTheme } from '../storage/prefs';
import {
  CheckMark,
  DemoBadge,
  DriverSheet,
  DSkeleton,
  ListAnchor,
  ListButton,
  ListGroup,
  ListItem,
  ListLink,
  Note,
  SectionTitle,
  SwitchRow,
} from '../ui';

/** Столько рейсов подряд вовремя дают статус «Надёжный водитель» (docs/PRODUCT.md, D-12). */
const RELIABLE_STREAK = 10;

/** Значение справа в строке настроек — серым, как в iOS. */
function Value({ children }: { children: string }) {
  return <span className="d-caption max-w-[45%] shrink-0 truncate text-right text-ink-muted">{children}</span>;
}

function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  return parts
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? '')
    .join('');
}

/** Достижение одной строкой: серия вовремя и что она даёт (или сколько осталось до статуса). */
function achievementLine(driver: DriverDTO, t: TFunction): string {
  if (driver.reliable) return t('driver.trip.reliable');
  return t('driver.trip.toReliable', { count: Math.max(1, RELIABLE_STREAK - driver.streak) });
}

function IdentityCard({ driver }: { driver: DriverDTO }) {
  const t = useT();
  const f = useFormat();
  return (
    <section className="flex flex-col gap-3 rounded-2xl border border-line bg-surface p-4 shadow-[var(--d-shadow-card)]">
      <div className="flex items-center gap-3">
        <span
          aria-hidden="true"
          className="grid size-14 shrink-0 place-items-center rounded-full bg-primary-soft text-xl font-bold text-primary-ink"
        >
          {initials(driver.name) || '·'}
        </span>
        <div className="min-w-0">
          <p className="d-title truncate">{driver.name}</p>
          <p className="d-num text-ink-muted">{f.phone(driver.phone)}</p>
        </div>
      </div>
      {driver.trips > 0 ? (
        <>
          {/* «Оценка 4,8» без шкалы и автора ничего не говорит — только рейсы и доля вовремя. */}
          <div className="grid grid-cols-2 gap-2">
            <div className="rounded-xl bg-surface-2 px-3 py-2">
              <p className="d-num text-xl font-bold leading-7">{f.number(driver.trips)}</p>
              <p className="d-caption text-ink-muted">{t('driver.profile.trips', { count: driver.trips })}</p>
            </div>
            <div className="rounded-xl bg-surface-2 px-3 py-2">
              <p className="d-num text-xl font-bold leading-7">{f.percent(driver.onTimePct)}</p>
              <p className="d-caption text-ink-muted">{t('driver.profile.onTime')}</p>
            </div>
          </div>
          <p className="d-caption text-ink-muted">
            {driver.streak > 0 && (
              <span className="font-semibold text-ink">{t('driver.trip.streak', { count: driver.streak })}. </span>
            )}
            {achievementLine(driver, t)}
          </p>
          <p className="d-caption text-ink-subtle">{t('driver.profile.privateHint')}</p>
        </>
      ) : (
        <p className="d-caption text-ink-muted">{t('driver.profile.noTrips')}</p>
      )}
    </section>
  );
}

function VehiclesSection() {
  const t = useT();
  const vehicles = useVehicles();
  return (
    <section aria-label={t('driver.profile.vehicles')}>
      <SectionTitle>{t('driver.profile.vehicles')}</SectionTitle>
      {vehicles.isPending ? (
        <DSkeleton className="h-28 rounded-xl" />
      ) : (
        <ListGroup>
          {(vehicles.data ?? []).map((vehicle) => (
            <ListItem
              key={vehicle.plate}
              leading={<PlateBadge plate={vehicle.plate} size="sm" />}
              title={<span className="d-caption text-ink-muted">{t(`driver.vehicleTypes.${vehicle.type}`)}</span>}
              trailing={<TruckSilhouette type={vehicle.type} className="h-7 w-[4.5rem] shrink-0 text-ink-subtle" />}
            />
          ))}
          <ListLink to={driverPaths.addVehicle} icon={Plus} tone="brand" chevron={false} title={t('driver.profile.addVehicle')} />
        </ListGroup>
      )}
    </section>
  );
}

const THEME_OPTIONS: ReadonlyArray<{ value: DriverTheme; label: TKey; icon: LucideIcon }> = [
  { value: 'light', label: 'driver.profile.themeLight', icon: Sun },
  { value: 'dark', label: 'driver.profile.themeDark', icon: Moon },
];

type SettingSheet = 'language' | 'theme' | null;

function SettingsSection() {
  const t = useT();
  const { lang, setLang } = useLang();
  const theme = usePrefs((prefs) => prefs.theme);
  const unread = useUnreadCount();
  const [sheet, setSheet] = useState<SettingSheet>(null);
  const save = useApiMutation((api, next: Lang) => api(endpoints.driverUpdateProfile, { body: { lang: next } }), {
    invalidate: [qk.me],
  });
  const chooseLang = (next: Lang) => {
    setLang(next);
    // Язык сохраняем и в профиле на сервере — на нём придут SMS.
    save.mutate(next);
    setSheet(null);
  };
  const chooseTheme = (next: DriverTheme) => {
    haptic('tap');
    prefsActions.setTheme(next);
    setSheet(null);
  };
  const themeLabel = THEME_OPTIONS.find((option) => option.value === theme)?.label ?? 'driver.profile.themeLight';

  return (
    <section aria-label={t('driver.profile.settings')}>
      <SectionTitle>{t('driver.profile.settings')}</SectionTitle>
      <ListGroup>
        <ListButton
          icon={Languages}
          title={t('driver.profile.language')}
          trailing={<Value>{LANG_OPTIONS.find((option) => option.lang === lang)?.label ?? ''}</Value>}
          chevron
          onClick={() => setSheet('language')}
        />
        <ListButton
          icon={Palette}
          title={t('driver.profile.theme')}
          trailing={<Value>{t(themeLabel)}</Value>}
          chevron
          onClick={() => setSheet('theme')}
        />
        <ListLink
          to={driverPaths.notifications}
          icon={Bell}
          title={t('driver.nav.notifications')}
          trailing={
            // Число — только на вкладке «Профиль»; здесь — точка: «загляните сюда».
            unread > 0 ? (
              <span className="size-2.5 shrink-0 rounded-full bg-danger">
                <span className="sr-only">{t('driver.nav.unread', { count: unread })}</span>
              </span>
            ) : undefined
          }
        />
      </ListGroup>
      <DriverSheet open={sheet === 'language'} onClose={() => setSheet(null)} title={t('driver.profile.language')}>
        <div className="pb-2">
          <LanguageOptions value={lang} label={t('driver.profile.language')} onChoose={chooseLang} />
        </div>
      </DriverSheet>
      <DriverSheet open={sheet === 'theme'} onClose={() => setSheet(null)} title={t('driver.profile.theme')}>
        <div className="flex flex-col gap-2 pb-2">
          <ListGroup role="radiogroup" label={t('driver.profile.theme')}>
            {THEME_OPTIONS.map(({ value, label, icon }) => (
              <ListButton
                key={value}
                role="radio"
                aria-checked={value === theme}
                icon={icon}
                title={t(label)}
                trailing={<CheckMark checked={value === theme} />}
                onClick={() => chooseTheme(value)}
              />
            ))}
          </ListGroup>
          <Note className="px-1">{t('driver.profile.themeHint')}</Note>
        </div>
      </DriverSheet>
    </section>
  );
}

/**
 * Статус геолокации для водителя. «Ведёт симулятор» (виртуальный GPS демо) — служебное: водителю
 * показываем то же, что при настоящем GPS (работает в рейсе или включится перед окном).
 */
function useShownGpsStatus(): GpsStatus {
  const { status } = useMotion();
  const visit = useCurrentVisit().data?.visit ?? null;
  const now = usePlantNow(30_000);
  if (status !== 'virtual' || isPresenterMode()) return status;
  return visit !== null && isWithinGpsWindow(visit, now) ? 'active' : 'idle';
}

function LocationSection() {
  const t = useT();
  const consent = usePrefs((prefs) => prefs.gpsConsent);
  const status = useShownGpsStatus();
  return (
    <section aria-label={t('driver.profile.gps')}>
      <SectionTitle>{t('driver.profile.gpsSection')}</SectionTitle>
      <ListGroup>
        <SwitchRow
          checked={consent === 'granted'}
          onChange={(checked) => prefsActions.setGpsConsent(checked ? 'granted' : 'denied')}
          title={t('driver.profile.gps')}
          subtitle={t(`driver.profile.gpsStatus.${status}`)}
        />
      </ListGroup>
      <Note className="mt-2 px-1">{t('driver.profile.gpsHint')}</Note>
    </section>
  );
}

/** Показ режима вождения имеет смысл, только пока есть незакрытый рейс: без него экран вождения пуст («Записей нет»). */
function useHasOpenTrip(): boolean {
  const visit = useCurrentVisit().data?.visit ?? null;
  return visit !== null && !isFinalStatus(visit.status);
}

/**
 * Для ведущего показа (?demo=1 или экран жюри /split — lib/presenter): виртуальный GPS и показ
 * режима вождения (только во время рейса — без рейса показывать нечего). Водитель этого раздела
 * не видит; виртуальный GPS в демо включён и так.
 */
function PresenterSection() {
  const t = useT();
  const { settings } = useBootstrap();
  const demo = useClock()?.dto.demo ?? settings.demoMode;
  const virtualGps = usePrefs((prefs) => prefs.virtualGps);
  const hasOpenTrip = useHasOpenTrip();
  if (!demo || !isPresenterMode()) return null;
  return (
    <section aria-label={t('driver.profile.presenter')}>
      <SectionTitle>{t('driver.profile.presenter')}</SectionTitle>
      <ListGroup>
        <SwitchRow
          checked={virtualGps}
          onChange={prefsActions.setVirtualGps}
          title={
            <span className="inline-flex items-center gap-2">
              {t('driver.profile.virtualGps')}
              <DemoBadge />
            </span>
          }
          subtitle={t('driver.profile.virtualGpsHint')}
        />
        {hasOpenTrip && (
          <ListButton
            icon={Gauge}
            title={t('driver.profile.drivingPreview')}
            subtitle={t('driver.profile.drivingPreviewHint')}
            chevron
            onClick={drivingActions.startPreview}
          />
        )}
      </ListGroup>
    </section>
  );
}

function HelpSection() {
  const t = useT();
  const dispatcherHref = useDispatcherHref();
  const current = useCurrentVisit();
  const visit = current.data?.visit ?? null;
  const hasPass = visit !== null && isPreGateStatus(visit.status);
  return (
    <section aria-label={t('driver.profile.help')}>
      <SectionTitle>{t('driver.profile.help')}</SectionTitle>
      <ListGroup>
        <ListAnchor href={dispatcherHref} icon={PhoneCall} title={t('driver.common.callDispatcher')} subtitle={t('driver.profile.dispatcherHint')} />
        {hasPass && <ListLink to={driverPaths.pass} icon={QrCode} title={t('driver.pass.title')} />}
      </ListGroup>
    </section>
  );
}

export function ProfileScreen() {
  const t = useT();
  const profile = useDriverProfile();
  const signOut = useDriverSignOut();
  return (
    <ScreenLayout title={t('driver.profile.title')} spacing="loose">
      {profile.data ? <IdentityCard driver={profile.data} /> : <DSkeleton className="h-40 rounded-2xl" />}
      <VehiclesSection />
      <SettingsSection />
      <LocationSection />
      <HelpSection />
      <PresenterSection />
      <section>
        <ListGroup>
          <ListButton icon={LogOut} tone="danger" title={t('driver.profile.signOut')} onClick={signOut} />
        </ListGroup>
        <Note className="mt-2 px-1">{t('driver.profile.signOutHint')}</Note>
      </section>
    </ScreenLayout>
  );
}
