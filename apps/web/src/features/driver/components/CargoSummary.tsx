/**
 * Что уже выбрано при записи — одной строкой над окнами: номер, груз и поставщик, справа
 * карандаш «Изменить груз» (назад к шагу груза). Водитель видит, на что записывается, не возвращаясь назад.
 */
import { Pencil } from 'lucide-react';
import { Link } from 'react-router';
import { useBootstrap } from '@/lib/bootstrap';
import { useT } from '@/lib/i18n';
import { PlateBadge } from '@/ui';
import type { CargoChoice } from '../routes';

export function CargoSummary({ cargo, changeTo }: { cargo: CargoChoice; changeTo?: string }) {
  const t = useT();
  const { materialName, supplierName } = useBootstrap();
  return (
    <div className="flex items-center gap-3 rounded-2xl bg-surface-2 px-3 py-2.5">
      <PlateBadge plate={cargo.plate} size="sm" />
      <p className="min-w-0 flex-1 leading-5">
        <span className="block truncate font-semibold">{materialName(cargo.materialId)}</span>
        {cargo.supplierId && (
          <span className="d-caption block truncate text-ink-muted">{supplierName(cargo.supplierId)}</span>
        )}
      </p>
      {changeTo && (
        <Link
          to={changeTo}
          replace
          aria-label={t('driver.booking.changeCargo')}
          title={t('driver.booking.changeCargo')}
          className="drv-tap -my-1 -mr-1 grid size-11 shrink-0 place-items-center rounded-full text-primary-ink hover:bg-surface-3"
        >
          <Pencil aria-hidden="true" className="size-5" />
        </Link>
      )}
    </div>
  );
}
