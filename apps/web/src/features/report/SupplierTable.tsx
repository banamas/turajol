/**
 * Поставщики (PRODUCT.md R-02, W-04): сколько привезли против накладных, вывод словами и переплата в ₸.
 * Вместо «CUSUM 3,4 из 5 σ» — «Систематически привозит меньше накладной» (docs/DATA_PRINCIPLES.md §3);
 * как это считается, рассказывает раскрывающаяся заметка под таблицей.
 */
import type { SupplierReportRow } from '@tz/shared';
import { Factory } from 'lucide-react';
import { useT } from '@/lib/i18n';
import { useFormat } from '@/lib/useFormat';
import { Badge, Card, CardHeader, cn, EmptyState, StatusPill } from '@/ui';
import { CUSUM_ALARM_SIGMAS, CUSUM_SIGMA_PCT } from './cusum';
import { roundKzt, sortSuppliers, SUPPLIER_STATUS_META, supplierStatus, supplierVerdict, weightText } from './supplierView';

/** Меньше этой доли процент не печатаем: округление до десятых дало бы «0 %». */
const PCT_SHOWN_MIN = 0.1;

/** «на 1,2 т меньше (0,7 %)», «на 40 кг больше» — без знаков «+/−», которые читают наоборот. */
function Difference({ row }: { row: SupplierReportRow }) {
  const t = useT();
  const f = useFormat();
  if (row.diffKg === 0) return <>{t('report.suppliers.same')}</>;
  const pct = Math.abs(row.diffPct);
  // 20 кг из 105 т — это не «0 %», а «< 0,1 %».
  const pctText =
    pct < PCT_SHOWN_MIN / 2 ? t('report.suppliers.pctBelow', { pct: f.percent(PCT_SHOWN_MIN, 1) }) : f.percent(pct, 1);
  const params = { weight: weightText(f, Math.abs(row.diffKg)), pct: pctText };
  return <>{t(row.diffKg > 0 ? 'report.suppliers.less' : 'report.suppliers.more', params)}</>;
}

function HowItWorks() {
  const t = useT();
  const f = useFormat();
  return (
    <details className="px-4 pb-4 text-sm sm:px-5">
      <summary className="cursor-pointer font-semibold text-primary-ink">{t('report.suppliers.how')}</summary>
      <p className="mt-2 max-w-4xl text-ink-muted">
        {t('report.suppliers.howText', { sigma: f.percent(CUSUM_SIGMA_PCT, 1), limit: CUSUM_ALARM_SIGMAS })}
      </p>
    </details>
  );
}

export function SupplierTable({ rows }: { rows: readonly SupplierReportRow[] }) {
  const t = useT();
  const f = useFormat();
  const totalOverpayment = rows.reduce((sum, row) => sum + Math.max(0, row.overpaymentKzt), 0);
  return (
    <Card as="section" aria-labelledby="report-suppliers-title" padding="none" className="print-avoid-break">
      <CardHeader
        className="px-4 pt-4 sm:px-5"
        icon={<Factory aria-hidden="true" />}
        title={<span id="report-suppliers-title">{t('report.suppliers.title')}</span>}
        subtitle={t('report.suppliers.subtitle')}
        actions={
          totalOverpayment > 0 ? (
            <Badge tone="danger">
              {t('report.suppliers.total', { kzt: f.kzt(roundKzt(totalOverpayment)) })}
            </Badge>
          ) : undefined
        }
      />
      {rows.length === 0 ? (
        <EmptyState title={t('report.suppliers.empty')} />
      ) : (
        <div className="overflow-x-auto print:overflow-visible">
          <table className="w-full text-sm print:text-xs">
            <thead className="border-y border-line bg-surface-2 text-xs uppercase tracking-wide text-ink-muted">
              <tr>
                <th scope="col" className="px-4 py-2 text-left font-semibold">
                  {t('report.suppliers.name')}
                </th>
                <th scope="col" className="px-2 py-2 text-right font-semibold">
                  {t('report.suppliers.trips')}
                </th>
                <th scope="col" className="px-2 py-2 text-right font-semibold">
                  {t('report.suppliers.declared')}
                </th>
                <th scope="col" className="px-2 py-2 text-right font-semibold">
                  {t('report.suppliers.net')}
                </th>
                <th scope="col" className="px-2 py-2 text-left font-semibold">
                  {t('report.suppliers.diff')}
                </th>
                <th scope="col" className="px-2 py-2 text-left font-semibold">
                  {t('report.suppliers.verdict')}
                </th>
                <th
                  scope="col"
                  title={t('report.suppliers.overpaymentHint')}
                  className="cursor-help px-4 py-2 text-right font-semibold underline decoration-dotted underline-offset-4"
                >
                  {t('report.suppliers.overpayment')}
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {sortSuppliers(rows).map((row) => {
                const status = supplierStatus(row);
                const meta = SUPPLIER_STATUS_META[status];
                const verdict = supplierVerdict(row);
                return (
                  <tr key={row.supplierId} className={cn(status === 'flagged' && 'bg-danger-soft/50')}>
                    <th scope="row" className="px-4 py-2 text-left font-semibold">
                      {row.name}
                    </th>
                    <td className="px-2 py-2 text-right font-mono">{f.number(row.trips)}</td>
                    <td className="whitespace-nowrap px-2 py-2 text-right font-mono">
                      {f.kgAsTonnes(row.declaredKg)}
                    </td>
                    <td className="whitespace-nowrap px-2 py-2 text-right font-mono">
                      {f.kgAsTonnes(row.netKg)}
                    </td>
                    <td className="whitespace-nowrap px-2 py-2">
                      <Difference row={row} />
                    </td>
                    <td className="px-2 py-2">
                      <StatusPill
                        tone={meta.tone}
                        icon={meta.icon}
                        label={t(`report.suppliers.status.${verdict}`)}
                        size="sm"
                        variant={status === 'flagged' ? 'solid' : 'soft'}
                      />
                    </td>
                    <td
                      className={cn(
                        'whitespace-nowrap px-4 py-2 text-right font-mono',
                        status === 'flagged' && 'font-bold text-danger-ink',
                      )}
                    >
                      {row.overpaymentKzt > 0 ? f.kzt(row.overpaymentKzt) : t('report.suppliers.none')}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      <HowItWorks />
    </Card>
  );
}
