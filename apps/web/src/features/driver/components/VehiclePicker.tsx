import type { VehicleDTO } from '@tz/shared';
import { Plus } from 'lucide-react';
import { Link } from 'react-router';
import { useT } from '@/lib/i18n';
import { cn, PlateBadge } from '@/ui';
import { dButtonClasses, SectionTitle } from '../ui';

export interface VehiclePickerProps {
  vehicles: readonly VehicleDTO[];
  plate: string;
  onPick: (plate: string) => void;
  addHref: string;
}

/** Выбор машины табличками номеров — так, как водитель привык их видеть. */
export function VehiclePicker({ vehicles, plate, onPick, addHref }: VehiclePickerProps) {
  const t = useT();
  return (
    <section>
      <SectionTitle>{t('driver.booking.vehicle')}</SectionTitle>
      <div role="radiogroup" aria-label={t('driver.booking.vehicle')} className="flex flex-wrap items-center gap-2">
        {vehicles.map((vehicle) => {
          const checked = vehicle.plate === plate;
          return (
            <button
              key={vehicle.plate}
              type="button"
              role="radio"
              aria-checked={checked}
              onClick={() => onPick(vehicle.plate)}
              className={cn(
                'grid min-h-12 place-items-center rounded-[10px] border-2 bg-surface px-2.5 py-1.5 transition-colors',
                checked ? 'border-primary' : 'border-line hover:border-line-strong',
              )}
            >
              <PlateBadge plate={vehicle.plate} size="md" />
            </button>
          );
        })}
        <Link to={addHref} className={dButtonClasses({ variant: 'link' })}>
          <Plus aria-hidden="true" />
          {t('driver.booking.addVehicle')}
        </Link>
      </div>
    </section>
  );
}
