/**
 * Все словари всех языков. Файл собирает неймспейсы — сами тексты живут в locales/<lang>/<ns>.ts,
 * и каждый владелец фичи правит только свои файлы. Новый неймспейс добавляется сюда в три места.
 */
import type { Lang } from '@tz/shared';
import ruCommon from './locales/ru/common';
import ruLanding from './locales/ru/landing';
import ruDriver from './locales/ru/driver';
import ruNotifications from './locales/ru/notifications';
import ruDispatcher from './locales/ru/dispatcher';
import ruAlerts from './locales/ru/alerts';
import ruReasons from './locales/ru/reasons';
import ruGate from './locales/ru/gate';
import ruScale from './locales/ru/scale';
import ruReport from './locales/ru/report';
import ruDemo from './locales/ru/demo';
import ruMap from './locales/ru/map';
import kkCommon from './locales/kk/common';
import kkLanding from './locales/kk/landing';
import kkDriver from './locales/kk/driver';
import kkNotifications from './locales/kk/notifications';
import kkDispatcher from './locales/kk/dispatcher';
import kkAlerts from './locales/kk/alerts';
import kkReasons from './locales/kk/reasons';
import kkGate from './locales/kk/gate';
import kkScale from './locales/kk/scale';
import kkReport from './locales/kk/report';
import kkDemo from './locales/kk/demo';
import kkMap from './locales/kk/map';
import enCommon from './locales/en/common';
import enLanding from './locales/en/landing';
import enDriver from './locales/en/driver';
import enNotifications from './locales/en/notifications';
import enDispatcher from './locales/en/dispatcher';
import enAlerts from './locales/en/alerts';
import enReasons from './locales/en/reasons';
import enGate from './locales/en/gate';
import enScale from './locales/en/scale';
import enReport from './locales/en/report';
import enDemo from './locales/en/demo';
import enMap from './locales/en/map';

const ru = {
  common: ruCommon,
  landing: ruLanding,
  driver: ruDriver,
  notifications: ruNotifications,
  dispatcher: ruDispatcher,
  alerts: ruAlerts,
  reasons: ruReasons,
  gate: ruGate,
  scale: ruScale,
  report: ruReport,
  demo: ruDemo,
  map: ruMap,
};

/** Форма словарей — по русскому (источник правды). */
export type Resources = typeof ru;
export type Namespace = keyof Resources;

export const resources: Readonly<Record<Lang, Resources>> = {
  ru,
  kk: {
    common: kkCommon,
    landing: kkLanding,
    driver: kkDriver,
    notifications: kkNotifications,
    dispatcher: kkDispatcher,
    alerts: kkAlerts,
    reasons: kkReasons,
    gate: kkGate,
    scale: kkScale,
    report: kkReport,
    demo: kkDemo,
    map: kkMap,
  },
  en: {
    common: enCommon,
    landing: enLanding,
    driver: enDriver,
    notifications: enNotifications,
    dispatcher: enDispatcher,
    alerts: enAlerts,
    reasons: enReasons,
    gate: enGate,
    scale: enScale,
    report: enReport,
    demo: enDemo,
    map: enMap,
  },
};
