/**
 * Отправка геолокации на сервер для прогноза прибытия — строго в рамках обещания водителю:
 * только с его согласия, только в рейсе (от 3 ч до окна и до выезда с завода), не чаще раза в минуту.
 * В демо с «виртуальным GPS» машину ведёт симулятор, и настоящие координаты телефона не уходят.
 */
import { endpoints, type VisitDTO } from '@tz/shared';
import { useQueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';
import { useApi } from '@/lib/auth';
import { useBootstrap } from '@/lib/bootstrap';
import { qk } from '@/lib/queryKeys';
import { useClock, usePlantNow } from '@/lib/store';
import { shouldSendPing, speedBetweenKmh, type GeoFix } from '../model/geo';
import { isWithinGpsWindow } from '../model/schedule';
import { isGeolocationAvailable, motionActions, type GpsStatus } from '../lib/motion';
import type { DriverCurrent } from '../storage/offlineCache';
import { usePrefs } from '../storage/prefs';

const WATCH_OPTIONS: PositionOptions = { enableHighAccuracy: true, maximumAge: 10_000, timeout: 30_000 };
const MAX_SPEED_KMH = 200;

/** Состояние слежения без учёта ошибок самого GPS (их сообщает watchPosition). */
function useGpsPlan(visit: VisitDTO | null): GpsStatus {
  const consent = usePrefs((prefs) => prefs.gpsConsent);
  const virtualGps = usePrefs((prefs) => prefs.virtualGps);
  const { settings } = useBootstrap();
  const demo = useClock()?.dto.demo ?? settings.demoMode;
  const now = usePlantNow(30_000);
  if (consent !== 'granted') return 'off';
  if (demo && virtualGps) return 'virtual';
  if (!isGeolocationAvailable()) return 'unsupported';
  return visit !== null && isWithinGpsWindow(visit, now) ? 'active' : 'idle';
}

function speedOf(position: GeolocationPosition, previous: GeoFix | null, fix: GeoFix): number | null {
  const measured = position.coords.speed;
  if (measured !== null && Number.isFinite(measured) && measured >= 0) return measured * 3.6;
  return previous === null ? null : speedBetweenKmh(previous, fix);
}

export function useGpsTracker(visit: VisitDTO | null): void {
  const api = useApi();
  const queryClient = useQueryClient();
  const plan = useGpsPlan(visit);
  const visitId = visit?.id ?? null;

  useEffect(() => {
    if (plan !== 'active' || visitId === null) {
      motionActions.setStatus(plan);
      return;
    }
    motionActions.setStatus('active');
    let previous: GeoFix | null = null;
    let lastSent: GeoFix | null = null;
    let sending = false;

    const send = (fix: GeoFix, speedKmh: number | null, accuracyM: number) => {
      sending = true;
      const body = {
        lat: fix.lat,
        lon: fix.lon,
        speedKmh: speedKmh === null ? null : Math.min(MAX_SPEED_KMH, speedKmh),
        accuracyM,
      };
      api(endpoints.driverLocation, { params: { id: visitId }, body })
        .then(({ eta }) => {
          lastSent = fix;
          queryClient.setQueryData<DriverCurrent>(qk.driver.current, (old) =>
            old?.visit?.id === visitId ? { ...old, visit: { ...old.visit, eta } } : old,
          );
        })
        // Точку без связи не копим: устаревшие координаты прогнозу не нужны, следующая уйдёт сама.
        .catch(() => undefined)
        .finally(() => {
          sending = false;
        });
    };

    const watchId = navigator.geolocation.watchPosition(
      (position) => {
        const fix: GeoFix = { lat: position.coords.latitude, lon: position.coords.longitude, at: Date.now() };
        const speedKmh = speedOf(position, previous, fix);
        previous = fix;
        motionActions.record(fix, speedKmh);
        motionActions.setStatus('active');
        if (!sending && shouldSendPing(lastSent, fix)) send(fix, speedKmh, position.coords.accuracy);
      },
      (error) => motionActions.setStatus(error.code === error.PERMISSION_DENIED ? 'denied' : 'error'),
      WATCH_OPTIONS,
    );
    return () => navigator.geolocation.clearWatch(watchId);
  }, [plan, visitId, api, queryClient]);
}
