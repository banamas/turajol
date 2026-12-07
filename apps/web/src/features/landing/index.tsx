/**
 * Главная: выбор рабочего места и большой QR-код «станьте водителем» для жюри.
 * Первое, что видят на проекторе, — поэтому один экран без прокрутки (1920×1080 и 1366×768):
 * слева заголовок и карточки ролей, справа QR. Без лозунгов и декораций.
 */
import {
  ChartColumn,
  LayoutDashboard,
  MonitorSmartphone,
  Scale,
  ScanLine,
  SlidersHorizontal,
  Truck,
  type LucideIcon,
} from 'lucide-react';
import { Link } from 'react-router';
import { useBootstrap } from '@/lib/bootstrap';
import { useT } from '@/lib/i18n';
import { useDemoUi, usePlantModel } from '@/lib/plantModel';
import { Badge, LangSelect, LangSwitch, LogoMark, PlantClock, Wordmark } from '@/ui';
import { DriverQr } from './DriverQr';
import { RoleCard } from './RoleCard';

/** Автор этой копии проекта. */
const AUTHOR_NAME = 'Әмірхан Асланұлы';

type RoleId = 'driver' | 'dispatcher' | 'gate' | 'scale' | 'report' | 'demo' | 'split';

interface RoleEntry {
  id: RoleId;
  icon: LucideIcon;
  /** Только в демо-режиме: пульт и экран для жюри на настоящем заводе не нужны. */
  demoOnly?: boolean;
}

const ROLES: readonly RoleEntry[] = [
  { id: 'driver', icon: Truck },
  { id: 'dispatcher', icon: LayoutDashboard },
  { id: 'gate', icon: ScanLine },
  { id: 'scale', icon: Scale },
  { id: 'report', icon: ChartColumn },
  { id: 'demo', icon: SlidersHorizontal, demoOnly: true },
  { id: 'split', icon: MonitorSmartphone, demoOnly: true },
];

export default function LandingPage() {
  const t = useT();
  const { settings, plantName } = useBootstrap();
  const demoMode = useDemoUi();
  const modelLabel = usePlantModel() && !demoMode;
  const roles = ROLES.filter((role) => !role.demoOnly || demoMode);

  return (
    <div className="flex min-h-dvh flex-col bg-bg">
      <header className="on-dark bg-navy text-white">
        {/*
          Телефон: в первой строке логотип и язык («РУС ▾» — системный список, три кнопки не влезают),
          во второй — «Демо-режим» и часы во всю ширину. С 640 px всё в одну строку и язык — тремя кнопками.
          Обёртки «contents/hidden», а не className: у переключателей свой display, а clsx конфликт классов не снимает.
        */}
        <div className="mx-auto flex w-full max-w-7xl flex-wrap items-center justify-between gap-x-4 gap-y-2 px-5 py-3 pt-safe lg:px-8">
          <Link to="/" className="flex items-center gap-3 rounded-lg">
            <LogoMark size={40} />
            <Wordmark className="text-lg" />
          </Link>
          <span className="contents sm:hidden">
            <LangSelect tone="onDark" />
          </span>
          <div className="flex w-full min-w-0 flex-wrap items-center justify-between gap-x-3 gap-y-2 sm:w-auto sm:justify-end">
            {demoMode && (
              <Badge tone="brand" variant="solid">
                {t('landing.demo.badge')}
              </Badge>
            )}
            {modelLabel && (
              <Badge tone="neutral" title={t('common.topbar.plantModelHint')}>
                {t('common.topbar.plantModel')}
              </Badge>
            )}
            <PlantClock />
            <span className="hidden sm:contents">
              <LangSwitch tone="onDark" />
            </span>
          </div>
        </div>
      </header>

      <main
        id="main"
        className="mx-auto grid w-full max-w-7xl flex-1 items-start gap-8 px-5 py-8 lg:grid-cols-[minmax(0,1fr)_minmax(320px,400px)] lg:px-8 xl:py-12"
      >
        <div className="flex min-w-0 flex-col gap-6">
          <div className="flex flex-col gap-2">
            <h1 className="font-display text-3xl font-extrabold leading-tight tracking-tight text-balance sm:text-4xl xl:text-5xl">
              {t('landing.hero.title')}
            </h1>
            <p className="max-w-2xl text-lg text-ink-muted">
              {t('landing.hero.lead', { plant: plantName() })}
            </p>
          </div>
          <section aria-labelledby="landing-roles-title" className="flex flex-col gap-3">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h2 id="landing-roles-title" className="text-xl font-extrabold">
                {t('landing.roles.title')}
              </h2>
              {demoMode && <p className="text-sm text-ink-muted">{t('landing.demo.hint')}</p>}
            </div>
            <ul className="grid gap-3 sm:grid-cols-2">
              {roles.map((role) => (
                <li key={role.id}>
                  <RoleCard
                    to={`/${role.id}`}
                    icon={role.icon}
                    title={t(`landing.roles.${role.id}.title`)}
                    description={t(`landing.roles.${role.id}.desc`)}
                    featured={role.id === 'driver'}
                  />
                </li>
              ))}
            </ul>
          </section>
        </div>
        <DriverQr />
      </main>
      <footer className="border-t border-line">
        <p className="mx-auto w-full max-w-7xl px-5 py-4 text-sm text-ink-muted lg:px-8">
          {t('landing.author')}: <span className="font-bold text-ink">{AUTHOR_NAME}</span>
        </p>
      </footer>
    </div>
  );
}
