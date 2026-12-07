/**
 * Вывод по поставщику словами вместо «CUSUM 3,4 из 5 σ» (docs/DATA_PRINCIPLES.md §3):
 *  - flagged — систематически привозит меньше накладной (сервер поднял тревогу);
 *  - watch — накопленный недовоз прошёл половину пути до тревоги: следим;
 *  - clean — в норме.
 */
import type { SupplierReportRow } from '@tz/shared';
import { CircleCheck, Eye, ShieldAlert, type LucideIcon } from 'lucide-react';
import type { Formatter } from '@/lib/format';
import type { Tone } from '@/ui';
import { cusumAlarmShare } from './cusum';

export type SupplierStatus = 'flagged' | 'watch' | 'clean';

/** Вывод словами: «в норме» уточняем, если за период привезли больше накладных, — это в пользу завода. */
export type SupplierVerdict = SupplierStatus | 'cleanMore';

/** С какой доли пути до тревоги говорим «следим». */
const WATCH_SHARE = 0.5;

export function supplierStatus(row: Pick<SupplierReportRow, 'flagged' | 'cusum'>): SupplierStatus {
  if (row.flagged) return 'flagged';
  return cusumAlarmShare(row.cusum) >= WATCH_SHARE ? 'watch' : 'clean';
}

/** diffKg = накладные − привезли: меньше нуля — перевес. */
export function supplierVerdict(row: Pick<SupplierReportRow, 'flagged' | 'cusum' | 'diffKg'>): SupplierVerdict {
  const status = supplierStatus(row);
  return status === 'clean' && row.diffKg < 0 ? 'cleanMore' : status;
}

export const SUPPLIER_STATUS_META: Readonly<Record<SupplierStatus, { tone: Tone; icon: LucideIcon }>> = {
  flagged: { tone: 'danger', icon: ShieldAlert },
  watch: { tone: 'warning', icon: Eye },
  clean: { tone: 'success', icon: CircleCheck },
};

/** Порядок строк: сначала проблемные, затем по переплате и числу рейсов. */
export function sortSuppliers(rows: readonly SupplierReportRow[]): SupplierReportRow[] {
  const rank: Record<SupplierStatus, number> = { flagged: 0, watch: 1, clean: 2 };
  return [...rows].sort(
    (a, b) =>
      rank[supplierStatus(a)] - rank[supplierStatus(b)] ||
      b.overpaymentKzt - a.overpaymentKzt ||
      b.trips - a.trips,
  );
}

/** Сумма «≈ … ₸» на сводке: до сотни тенге — точнее «примерно» не бывает. */
export function roundKzt(amount: number): number {
  return Math.round(amount / 100) * 100;
}

/** До тонны вес пишем в килограммах: «на 40 кг больше», а не «на 0 т больше». */
const KG_BELOW = 1000;

/** Вес расхождения: «400 кг» или «1,2 т». */
export function weightText(f: Pick<Formatter, 'kg' | 'kgAsTonnes'>, kg: number): string {
  return Math.abs(kg) < KG_BELOW ? f.kg(kg) : f.kgAsTonnes(kg);
}
