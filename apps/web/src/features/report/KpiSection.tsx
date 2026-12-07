/**
 * Отчёт отвечает на два вопроса руководителя (docs/DATA_PRINCIPLES.md §1):
 *  1) «Стало ли лучше, чем до внедрения, и насколько?» — три показателя пилота (слайд 8) одной фразой:
 *     «Ожидание у ворот: 9 мин — было 95 мин, цель ≤ 48 мин ✓»;
 *  2) «Где теряем деньги?» — недовес по накладным в ₸, простой весов, неявки.
 * Нет данных — пишем, почему, вместо нуля.
 */
import type { KpiDTO, SupplierReportRow } from '@tz/shared';
import {
  CalendarCheck,
  CircleCheck,
  CircleDashed,
  Hourglass,
  PackageX,
  Scale,
  Truck,
  UserX,
  type LucideIcon,
} from 'lucide-react';
import type { ReactNode } from 'react';
import { useT } from '@/lib/i18n';
import { useFormat } from '@/lib/useFormat';
import { cn } from '@/ui';
import { bySlotStatement, discrepancySummary, trucksStatement, waitStatement } from './kpiView';
import { roundKzt, supplierStatus, weightText } from './supplierView';

export interface KpiSectionProps {
  kpi: KpiDTO;
  suppliers: readonly SupplierReportRow[];
  /** Период ещё идёт — «машин обслужено» сравниваем «к этому часу». */
  inProgress: boolean;
  /** За период уже было первое взвешивание — без него среднее ожидание у ворот не измерено. */
  gateWaitMeasured: boolean;
}

function GoalMark({ reached }: { reached: boolean }) {
  const t = useT();
  return reached ? (
    <span className="inline-flex items-center gap-1 font-semibold text-success-ink">
      <CircleCheck aria-hidden="true" className="size-4" />
      {t('report.kpi.reached')}
    </span>
  ) : (
    <span className="inline-flex items-center gap-1 text-ink-muted">
      <CircleDashed aria-hidden="true" className="size-4" />
      {t('report.kpi.missed')}
    </span>
  );
}

interface StatementProps {
  icon: LucideIcon;
  label: string;
  /** Уже отформатированное значение; null — данных нет, вместо числа — empty. */
  value: string | null;
  unit?: string;
  /** «было 95 мин · цель ≤ 48 мин». */
  comparison?: string;
  reached?: boolean | null;
  hint?: string;
  empty?: string;
  size?: 'lg' | 'md';
}

/** Показатель одной фразой: подпись, число с единицей, «было / цель» и достигнута ли цель. */
function Statement({
  icon: Icon,
  label,
  value,
  unit,
  comparison,
  reached,
  hint,
  empty,
  size = 'lg',
}: StatementProps) {
  return (
    <div
      role="group"
      aria-label={label}
      className="flex flex-col gap-2 rounded-2xl border border-line bg-surface p-4 shadow-card sm:p-5"
    >
      <p className="flex items-center gap-2 font-semibold text-ink-muted">
        <Icon aria-hidden="true" className="size-5 shrink-0" />
        {label}
      </p>
      {value === null ? (
        <p className="text-lg font-semibold text-ink-muted">{empty}</p>
      ) : (
        <>
          <p className="flex items-baseline gap-1.5 text-ink">
            <span
              className={cn(
                'font-display font-extrabold tabular-nums leading-none',
                size === 'lg' ? 'text-5xl' : 'text-3xl',
              )}
            >
              {value}
            </span>
            {unit && (
              <span className={cn('font-semibold text-ink-muted', size === 'lg' ? 'text-xl' : 'text-base')}>
                {unit}
              </span>
            )}
          </p>
          {(comparison || (reached !== undefined && reached !== null)) && (
            <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-ink">
              {comparison && <span>{comparison}</span>}
              {reached !== undefined && reached !== null && <GoalMark reached={reached} />}
            </p>
          )}
        </>
      )}
      {hint && <p className="text-sm text-ink-subtle">{hint}</p>}
    </div>
  );
}

function SectionTitle({ children }: { children: ReactNode }) {
  return <h2 className="text-xl font-extrabold text-ink">{children}</h2>;
}

/** «Стало ли лучше»: ожидание у ворот, машин обслужено, заезды в своё окно. */
export function KpiSection({ kpi, inProgress, gateWaitMeasured }: Omit<KpiSectionProps, 'suppliers'>) {
  const t = useT();
  const f = useFormat();
  const minutes = t('common.units.min');
  const wait = waitStatement(kpi, gateWaitMeasured);
  const trucks = trucksStatement(kpi, inProgress);
  const bySlot = bySlotStatement(kpi);

  const trucksComparison =
    trucks.baseline === null || trucks.target === null
      ? undefined
      : trucks.live
        ? `${t('report.kpi.wasByNow', { value: f.number(trucks.baseline) })} · ${t('report.kpi.targetByNow', { value: f.number(trucks.target) })}`
        : `${t('report.kpi.was', { value: f.number(trucks.baseline) })} · ${t('report.kpi.targetAtLeast', { value: f.number(trucks.target) })}`;

  return (
    <section aria-labelledby="report-kpi-title" className="flex flex-col gap-3">
      <SectionTitle>
        <span id="report-kpi-title">{t('report.kpi.title')}</span>
      </SectionTitle>
      <div className="grid gap-4 md:grid-cols-3">
        <Statement
          icon={Hourglass}
          label={t('report.kpi.wait')}
          value={wait ? f.number(wait.valueMin, 0) : null}
          unit={minutes}
          comparison={
            wait
              ? `${t('report.kpi.was', { value: f.minutes(wait.baselineMin) })} · ${t('report.kpi.targetAtMost', { value: f.minutes(wait.targetMin) })}`
              : undefined
          }
          reached={wait?.reached}
          hint={t('report.kpi.waitHint')}
          empty={t('report.kpi.waitNone')}
        />
        <Statement
          icon={Truck}
          label={t('report.kpi.trucks')}
          value={f.number(trucks.completed)}
          comparison={trucksComparison ?? t('report.kpi.trucksNoBaseline')}
          reached={trucks.reached}
          hint={t('report.kpi.trucksHint')}
        />
        <Statement
          icon={CalendarCheck}
          label={t('report.kpi.bySlot')}
          value={bySlot ? f.number(bySlot.pct) : null}
          unit="%"
          comparison={
            bySlot
              ? `${t('report.kpi.bySlotOf', { onTime: bySlot.onTime, count: bySlot.arrivals })} · ${t('report.kpi.targetAtLeast', { value: f.percent(bySlot.target) })}`
              : undefined
          }
          reached={bySlot?.reached}
          empty={t('report.kpi.bySlotNone')}
        />
      </div>
    </section>
  );
}

/** «Где теряем деньги»: недовес в ₸, занятость весов, неявки. */
export function MoneySection({ kpi, suppliers }: Pick<KpiSectionProps, 'kpi' | 'suppliers'>) {
  const t = useT();
  const f = useFormat();
  const overpayment = suppliers.reduce((sum, row) => sum + Math.max(0, row.overpaymentKzt), 0);
  const flagged = suppliers.filter((row) => supplierStatus(row) === 'flagged').length;
  const discrepancy = discrepancySummary(kpi);
  // Переплата есть, а рейсов с недовесом вне допуска нет — значит, она из мелкого недовеса в допуске.
  const smallOnly = overpayment > 0 && flagged === 0 && discrepancy.kind !== 'short';
  const hints = [
    flagged > 0 ? t('report.money.shortfallFlagged', { count: flagged }) : null,
    discrepancy.kind === 'short'
      ? t('report.money.shortfallHint', { count: discrepancy.trips, weight: weightText(f, discrepancy.shortKg) })
      : null,
    discrepancy.kind === 'over' ? t('report.money.overHint', { count: discrepancy.trips }) : null,
    smallOnly ? t('report.money.shortfallSmall') : null,
  ].filter((hint): hint is string => hint !== null);
  const shortfallHint = hints.length > 0 ? hints.join(' · ') : undefined;
  return (
    <section aria-labelledby="report-money-title" className="flex flex-col gap-3">
      <SectionTitle>
        <span id="report-money-title">{t('report.money.title')}</span>
      </SectionTitle>
      <div className="grid gap-4 md:grid-cols-3">
        <Statement
          size="md"
          icon={PackageX}
          label={t('report.money.shortfall')}
          value={
            overpayment > 0 ? t('report.money.shortfallValue', { kzt: f.kzt(roundKzt(overpayment)) }) : null
          }
          hint={shortfallHint}
          empty={t(discrepancy.kind === 'over' ? 'report.money.shortfallNoLoss' : 'report.money.shortfallNone')}
        />
        <Statement
          size="md"
          icon={Scale}
          label={t('report.money.util')}
          value={kpi.weighbridgeUtilPct > 0 ? f.number(kpi.weighbridgeUtilPct, 0) : null}
          unit="%"
          hint={t('report.money.utilHint')}
          empty={t('report.money.utilNone')}
        />
        <Statement
          size="md"
          icon={UserX}
          label={t('report.money.noShows')}
          value={kpi.noShows > 0 ? t('report.money.noShowsValue', { count: kpi.noShows }) : null}
          hint={kpi.noShows > 0 ? t('report.money.noShowsHint') : undefined}
          empty={t('report.money.noShowsNone')}
        />
      </div>
    </section>
  );
}
