/**
 * Итог второго взвешивания простыми словами (docs/DATA_PRINCIPLES.md §2, §5):
 * «Нетто 24 180 кг, по накладной 24 400 кг. Привезли на 220 кг меньше, чем в накладной — это в допуске ± 250 кг.»
 * При недовозе сверх допуска — сумма переплаты в ₸.
 */
import type { VisitDTO } from '@tz/shared';
import { useBootstrap } from '@/lib/bootstrap';
import { useT } from '@/lib/i18n';
import { useFormat } from '@/lib/useFormat';
import { discrepancyCostKzt, discrepancyKind } from './weighing';

export interface ResultText {
  /** «Нетто …, по накладной ….» */
  numbers: string;
  /** «Привезли на … меньше … — это в допуске ± …» или null, если накладной нет. */
  comparison: string | null;
  /** «Переплата ≈ … ₸.» — только для недовоза сверх допуска. */
  cost: string | null;
}

export function useResultText(): (visit: VisitDTO) => ResultText | null {
  const t = useT();
  const f = useFormat();
  const { material } = useBootstrap();
  return (visit) => {
    const { netKg, diffKg, toleranceKg, verdict } = visit.weights;
    if (netKg === null) return null;
    if (visit.declaredNetKg === null || diffKg === null) {
      return { numbers: `${t('scale.result.net')} ${f.kg(netKg)}.`, comparison: null, cost: null };
    }
    const kind = discrepancyKind(diffKg);
    const base = t(`scale.result.compare.${visit.direction}.${kind}`, { kg: f.kg(Math.abs(diffKg)) });
    const tolerance =
      kind === 'exact' || toleranceKg === null
        ? '.'
        : t(verdict === 'ok' ? 'scale.result.withinTolerance' : 'scale.result.overTolerance', {
            kg: f.kg(toleranceKg),
          });
    const shortfall = visit.direction === 'inbound' && diffKg > 0 && verdict !== null && verdict !== 'ok';
    const price = material(visit.materialId)?.priceKztPerT ?? 0;
    return {
      numbers: t('scale.result.netVsDeclared', { net: f.kg(netKg), declared: f.kg(visit.declaredNetKg) }),
      comparison: `${base}${tolerance}`,
      cost:
        shortfall && price > 0
          ? t('scale.result.cost', { kzt: f.kzt(discrepancyCostKzt(diffKg, price)) })
          : null,
    };
  };
}
