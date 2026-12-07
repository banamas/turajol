/**
 * Пока машина на стоянке — то, что полезно в ожидании: подсказка заглушить двигатель (литры и тенге —
 * понятная выгода) и что есть рядом: туалет, вода, столовая. Где стоять и куда ехать по вызову —
 * теперь на карте рейса; обещание «можно отойти — вызовем» уже сказано в статусе.
 */
import type { FacilityDTO, FacilityKind, VisitDTO } from '@tz/shared';
import {
  Fuel,
  GlassWater,
  MoonStar,
  ShowerHead,
  SquareParking,
  Toilet,
  Utensils,
  type LucideIcon,
} from 'lucide-react';
import { useBootstrap } from '@/lib/bootstrap';
import { useT } from '@/lib/i18n';
import { useFormat } from '@/lib/useFormat';
import { estimateParkingWaitMin, idlingSavings, shouldNudgeIdling } from '../model/waiting';
import { cn } from '@/ui';

const FACILITY_ICON: Readonly<Record<FacilityKind, LucideIcon>> = {
  parking: SquareParking,
  toilet: Toilet,
  water: GlassWater,
  cafe: Utensils,
  shower: ShowerHead,
  prayer: MoonStar,
};

/** Круглосуточно — часы не пишем: «24/7» у каждого пункта ничего не добавляет. */
const ALWAYS_OPEN = '24/7';

function IdlingNudge({ waitMin }: { waitMin: number }) {
  const t = useT();
  const f = useFormat();
  const { litres, kzt } = idlingSavings(waitMin);
  return (
    <div className="flex items-start gap-3 border-t border-line pt-4">
      <Fuel aria-hidden="true" className="size-6 shrink-0 text-ink-muted" />
      <div className="min-w-0">
        <p className="font-semibold">{t('driver.parking.idlingTitle')}</p>
        <p className="d-caption text-ink-muted">
          {t('driver.parking.idling', {
            wait: f.minutes(waitMin),
            litres: f.number(litres, 1),
            money: f.kzt(kzt),
          })}
        </p>
      </div>
    </div>
  );
}

function FacilityRow({ facility }: { facility: FacilityDTO }) {
  const f = useFormat();
  const Icon = FACILITY_ICON[facility.kind];
  return (
    <li className="flex min-h-11 items-center gap-3 py-2">
      <Icon aria-hidden="true" className="size-6 shrink-0 text-ink-muted" />
      <span className="min-w-0 flex-1">{f.text(facility.name)}</span>
      {facility.hours !== ALWAYS_OPEN && (
        <span className="d-caption d-num shrink-0 text-ink-muted">{facility.hours}</span>
      )}
    </li>
  );
}

function Facilities() {
  const t = useT();
  const { facilities } = useBootstrap();
  // Сама стоянка в списке «что рядом» — лишняя: водитель уже на ней.
  const nearby = facilities.filter((facility) => facility.kind !== 'parking');
  if (nearby.length === 0) return null;
  return (
    <div className="border-t border-line pt-3">
      <h3 className="d-caption font-semibold text-ink-muted">{t('driver.parking.facilities')}</h3>
      <ul className="mt-1 flex flex-col divide-y divide-line">
        {nearby.map((facility) => (
          <FacilityRow key={facility.kind} facility={facility} />
        ))}
      </ul>
    </div>
  );
}

export function ParkingCard({ visit, now, className }: { visit: VisitDTO; now: number; className?: string }) {
  const t = useT();
  const { settings } = useBootstrap();
  const waitMin = estimateParkingWaitMin(visit, settings, now);
  return (
    <section aria-label={t('driver.parking.title')} className={cn('flex flex-col gap-4', className)}>
      <h3 className="d-heading">{t('driver.parking.title')}</h3>
      {shouldNudgeIdling(waitMin) && <IdlingNudge waitMin={waitMin} />}
      <Facilities />
    </section>
  );
}
