/**
 * Настройки водителя на этом телефоне: пройден ли выбор языка, согласие на геолокацию,
 * «виртуальный GPS» демо, тема, последняя машина. На сервер не уходят — это устройство, а не аккаунт.
 */
import { z } from 'zod';
import { createPersistentStore, useStoreValue } from './persistentStore';

/**
 * Тема — только по выбору водителя: светлая всегда (и вечером), тёмная — если он включил её сам.
 * Старое значение «Авто» (ночью тёмная) читается как светлая: тема не меняется посреди сценария.
 */
export const DRIVER_THEMES = ['light', 'dark'] as const;
export type DriverTheme = (typeof DRIVER_THEMES)[number];

const ThemeSchema = z.preprocess((value) => (value === 'auto' ? 'light' : value), z.enum(DRIVER_THEMES));

/** Сколько подтверждённых вызовов помнить (ключи «визит:время вызова»). */
const MAX_ACKED_CALLS = 20;

export const DriverPrefsSchema = z.object({
  /** Первый экран — выбор языка — пройден. */
  langChosen: z.boolean().default(false),
  /** null — ещё не спрашивали. */
  gpsConsent: z.enum(['granted', 'denied']).nullable().default(null),
  /** Демо: машину по маршруту ведёт симулятор, настоящий GPS телефона не отправляем. */
  virtualGps: z.boolean().default(true),
  theme: ThemeSchema.default('light'),
  /** Машина, на которой записывались в прошлый раз, — её предлагаем первой. */
  lastPlate: z.string().nullable().default(null),
  /** Новый водитель подтвердил телефон, но ещё не назвал имя. */
  needsName: z.boolean().default(false),
  /** Вызовы на КПП, на которые водитель уже ответил «Еду», — чтобы тревога не повторялась. */
  ackedCalls: z.array(z.string()).default([]),
  /** Подсказку «Установить приложение» уже показывали (после первой записи — один раз). */
  installOffered: z.boolean().default(false),
});
export type DriverPrefs = z.infer<typeof DriverPrefsSchema>;

const DEFAULT_PREFS: DriverPrefs = DriverPrefsSchema.parse({});

export const prefsStore = createPersistentStore('tz.driver.prefs', DriverPrefsSchema, DEFAULT_PREFS);

function patch(update: Partial<DriverPrefs>): void {
  prefsStore.setState((state) => ({ ...state, ...update }));
}

export const prefsActions = {
  chooseLanguage: () => patch({ langChosen: true }),
  /** «Назад» с первого шага входа — снова экран выбора языка. */
  resetLanguage: () => patch({ langChosen: false }),
  setGpsConsent: (gpsConsent: 'granted' | 'denied') => patch({ gpsConsent }),
  setVirtualGps: (virtualGps: boolean) => patch({ virtualGps }),
  setTheme: (theme: DriverTheme) => patch({ theme }),
  rememberPlate: (lastPlate: string) => patch({ lastPlate }),
  setNeedsName: (needsName: boolean) => patch({ needsName }),
  markInstallOffered: () => patch({ installOffered: true }),
  ackCall(key: string): void {
    prefsStore.setState((state) =>
      state.ackedCalls.includes(key)
        ? state
        : { ...state, ackedCalls: [...state.ackedCalls, key].slice(-MAX_ACKED_CALLS) },
    );
  },
  /** Выход из аккаунта: забываем всё личное, но язык, тему и ответ про установку оставляем. */
  forgetAccount(): void {
    prefsStore.setState((state) => ({
      ...DEFAULT_PREFS,
      langChosen: state.langChosen,
      theme: state.theme,
      installOffered: state.installOffered,
    }));
  },
};

export function usePrefs<S>(selector: (prefs: DriverPrefs) => S): S {
  return useStoreValue(prefsStore, selector);
}

/** Ключ вызова: повторный вызов той же машины (после истечения первого) — новая тревога. */
export function callKey(visitId: string, calledAt: number | null): string {
  return `${visitId}:${calledAt ?? 0}`;
}
