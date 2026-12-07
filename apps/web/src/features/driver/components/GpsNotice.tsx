/**
 * Обещание про геолокацию — на виду, пока она собирается (drivers-ux №31): «включена до выезда
 * с завода» и зачем. Страх слежки снимает ограничение, сказанное на экране рейса, а не только
 * при согласии. Нажатие ведёт в профиль, где геолокацию можно выключить.
 */
import type { VisitDTO } from '@tz/shared';
import { MapPin } from 'lucide-react';
import { Link } from 'react-router';
import { useT } from '@/lib/i18n';
import { useMotion } from '../lib/motion';
import { isWithinGpsWindow } from '../model/schedule';
import { driverPaths } from '../routes';

export function GpsNotice({ visit, now }: { visit: VisitDTO; now: number }) {
  const t = useT();
  const { status } = useMotion();
  if (!isWithinGpsWindow(visit, now)) return null;
  let text: string;
  if (status === 'active') text = t('driver.facts.gpsOn');
  // Демо с виртуальным GPS: координаты телефона не уходят — так и говорим, но правило показываем.
  else if (status === 'virtual') text = t('driver.facts.gpsVirtual');
  else return null;
  return (
    <Link
      to={driverPaths.profile}
      className="d-caption flex min-h-12 items-center gap-2 self-start px-1 text-ink-muted underline-offset-4 hover:underline"
    >
      <MapPin aria-hidden="true" className="size-[1.125rem] shrink-0" />
      {text}
    </Link>
  );
}
