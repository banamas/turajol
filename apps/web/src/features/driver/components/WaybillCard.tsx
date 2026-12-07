import type { WaybillDTO } from '@tz/shared';
import { FileText } from 'lucide-react';
import { useBootstrap } from '@/lib/bootstrap';
import { useT } from '@/lib/i18n';
import { useFormat } from '@/lib/useFormat';
import { ListButton } from '../ui';

/**
 * Накладная на машину строкой списка: одно касание — и груз, поставщик и вес заполнены сами.
 * Заголовок — груз; поставщик, номер накладной и вес — подпись.
 */
export function WaybillRow({ waybill, onPick }: { waybill: WaybillDTO; onPick: () => void }) {
  const t = useT();
  const f = useFormat();
  const { materialName } = useBootstrap();
  return (
    <ListButton
      icon={FileText}
      tone="brand"
      title={<span className="text-ink">{materialName(waybill.materialId)}</span>}
      subtitle={
        <>
          <span className="block truncate">{waybill.supplierName}</span>
          <span className="block">
            {t(`driver.booking.waybillKind.${waybill.kind}`)} № {waybill.number} ·{' '}
            {t('driver.booking.waybillNet', { net: f.kgAsTonnes(waybill.declaredNetKg) })}
          </span>
        </>
      }
      chevron
      onClick={onPick}
    />
  );
}
