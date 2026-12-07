/**
 * Режим вождения: машина едет быстрее 10 км/ч — экран только для чтения, крупный текст, без кнопок.
 * Ст. 591 КоАП РК запрещает касаться телефона за рулём (камеры штрафуют с 12.03.2026),
 * NHTSA — не больше 2 с на один взгляд. Выходим из режима, только когда машина стоит 15 с,
 * чтобы экран не «мигал» на светофорах и в пробке.
 */
import { useEffect, useReducer, useState } from 'react';
import { createStore } from '@/lib/store';
import { useMotion } from '../lib/motion';
import { useStoreValue } from '../storage/persistentStore';

export const DRIVING_SPEED_KMH = 10;
const STOPPED_CONFIRM_MS = 15_000;
/** Замер старше минуты — GPS потерян (тоннель, телефон в бардачке): не держим экран заблокированным. */
const STALE_FIX_MS = 60_000;
/** «Я пассажир» действует 2 ч — потом режим снова включится сам. */
const PASSENGER_MS = 2 * 60 * 60_000;

interface DrivingOverrides {
  passengerUntil: number | null;
  /** Показ режима для жюри/обучения из профиля — без настоящего движения. */
  preview: boolean;
}

const overridesStore = createStore<DrivingOverrides>({ passengerUntil: null, preview: false });

export const drivingActions = {
  iAmPassenger(): void {
    overridesStore.setState((state) => ({
      ...state,
      passengerUntil: Date.now() + PASSENGER_MS,
      preview: false,
    }));
  },
  startPreview(): void {
    overridesStore.setState((state) => ({ ...state, preview: true }));
  },
  stopPreview(): void {
    overridesStore.setState((state) => ({ ...state, preview: false }));
  },
};

function isMovingNow(speedKmh: number | null, fixAt: number | null): boolean {
  return (
    speedKmh !== null && fixAt !== null && speedKmh > DRIVING_SPEED_KMH && Date.now() - fixAt < STALE_FIX_MS
  );
}

export interface DrivingMode {
  /** Показывать экран вождения. */
  active: boolean;
  /** Это показ из профиля, а не настоящее движение. */
  preview: boolean;
}

/** Как часто перепроверять «свежесть» замера, пока экран вождения открыт. */
const RECHECK_MS = 5_000;

export function useDrivingMode(): DrivingMode {
  const { speedKmh, lastFix } = useMotion();
  const overrides = useStoreValue(overridesStore, (state) => state);
  const [driving, setDriving] = useState(false);
  const [, recheck] = useReducer((n: number) => n + 1, 0);
  // Пересчитывается при каждой отрисовке: новый замер или перепроверка по таймеру.
  const movingNow = isMovingNow(speedKmh, lastFix?.at ?? null);

  useEffect(() => {
    if (!driving) return;
    const timer = window.setInterval(recheck, RECHECK_MS);
    return () => window.clearInterval(timer);
  }, [driving]);

  useEffect(() => {
    if (movingNow) {
      setDriving(true);
      return;
    }
    // Остановились или GPS пропал: ждём подтверждения, а потом снимаем блокировку.
    const timer = window.setTimeout(() => setDriving(false), STOPPED_CONFIRM_MS);
    return () => window.clearTimeout(timer);
  }, [movingNow]);

  const passenger = overrides.passengerUntil !== null && Date.now() < overrides.passengerUntil;
  return { active: overrides.preview || (driving && !passenger), preview: overrides.preview };
}
