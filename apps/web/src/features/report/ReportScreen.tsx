/**
 * Отчёт за смену (/report) в порядке вопросов руководителя (docs/DATA_PRINCIPLES.md §1):
 *  1) стало ли лучше — три показателя пилота против «до внедрения» и цели, заезды по часам;
 *  2) где теряем деньги — недовес в ₸, простой весов, неявки, поставщики против накладных;
 *  3) подробности — где машина проводит время, выгрузки и интеграции, список рейсов.
 * Страница печатается: элементы управления скрыты, графики и таблицы — на белом.
 */
import { endpoints } from '@tz/shared';
import { ChartColumn, ChevronLeft, ChevronRight, FlaskConical, Printer, RefreshCw } from 'lucide-react';
import { useId } from 'react';
import { useBootstrap } from '@/lib/bootstrap';
import { useErrorMessage } from '@/lib/errors';
import { usePlantModel } from '@/lib/plantModel';
import { useT } from '@/lib/i18n';
import { useApiQuery } from '@/lib/query';
import { qk } from '@/lib/queryKeys';
import { usePlantNow } from '@/lib/store';
import { useFormat } from '@/lib/useFormat';
import { Badge, Button, DataAge, EmptyState, IconButton, Segmented, Spinner } from '@/ui';
import { HourlyChart } from './HourlyChart';
import { IntegrationPanel } from './IntegrationPanel';
import { KpiSection, MoneySection } from './KpiSection';
import { hasGateWaitSample, shiftName } from './kpiView';
import { SupplierTable } from './SupplierTable';
import { TurnaroundCard } from './TurnaroundCard';
import { reportPeriod, shiftDate, useReportParams, WHOLE_DAY } from './useReportParams';
import { VisitsTable } from './VisitsTable';

function PeriodControls() {
  const t = useT();
  const dateId = useId();
  const { settings } = useBootstrap();
  const { date, shiftId, setDate, setShift } = useReportParams();
  return (
    <div className="no-print flex flex-wrap items-center gap-2">
      <div className="flex items-center gap-1">
        <IconButton
          icon={<ChevronLeft aria-hidden="true" />}
          label={t('report.period.prevDay')}
          variant="secondary"
          onClick={() => setDate(shiftDate(date, -1, settings.utcOffsetMin))}
        />
        <label htmlFor={dateId} className="sr-only">
          {t('report.period.date')}
        </label>
        <input
          id={dateId}
          type="date"
          value={date}
          onChange={(event) => event.target.value && setDate(event.target.value)}
          className="h-11 rounded-xl border border-line-strong bg-surface px-3 font-mono text-ink"
        />
        <IconButton
          icon={<ChevronRight aria-hidden="true" />}
          label={t('report.period.nextDay')}
          variant="secondary"
          onClick={() => setDate(shiftDate(date, 1, settings.utcOffsetMin))}
        />
      </div>
      <Segmented
        label={t('report.period.shift')}
        value={shiftId ?? WHOLE_DAY}
        onChange={(value) => setShift(value === WHOLE_DAY ? null : value)}
        options={[
          ...settings.shifts.map((shift) => ({
            value: shift.id,
            label: `${shiftName(t, shift)} ${shift.start}–${shift.end}`,
          })),
          { value: WHOLE_DAY, label: t('report.period.wholeDay') },
        ]}
      />
    </div>
  );
}

export function ReportScreen() {
  const t = useT();
  const f = useFormat();
  const describeError = useErrorMessage();
  const { settings, plantName } = useBootstrap();
  const plantModel = usePlantModel();
  const { date, shiftId, shift } = useReportParams();
  const now = usePlantNow(30_000);
  const period = reportPeriod(date, shift, settings.utcOffsetMin);
  const inProgress = period.from <= now && now < period.to;

  const report = useApiQuery(
    qk.report(date, shiftId),
    (api, signal) => api(endpoints.reportShift, { query: { date, shiftId: shiftId ?? undefined }, signal }),
    { refetchInterval: inProgress ? 15_000 : false },
  );

  const periodLabel = shift
    ? t('report.period.shiftLabel', {
        shift: shiftName(t, shift),
        from: shift.start,
        to: shift.end,
        date: f.date(period.from),
      })
    : t('report.period.dayLabel', { date: f.date(period.from) });

  return (
    <div className="mx-auto flex w-full max-w-[1920px] flex-1 flex-col gap-4 p-4 print:p-0">
      {/* Таблицы поставщиков и рейсов шире книжного A4 — печатаем альбомно, только пока открыт отчёт. */}
      <style>{'@page { size: A4 landscape; margin: 10mm; }'}</style>
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex flex-col gap-1">
          <p className="text-sm text-ink-muted">{plantName()}</p>
          <h1 className="flex flex-wrap items-center gap-3 text-3xl font-extrabold">
            {t('report.title')}
            {plantModel && (
              <Badge
                tone="brand"
                icon={<FlaskConical aria-hidden="true" />}
                title={t('report.simulationHint')}
              >
                {t('report.simulation')}
              </Badge>
            )}
          </h1>
          <p className="text-lg font-semibold text-ink">{periodLabel}</p>
          {inProgress && <p className="text-sm text-ink-muted">{t('report.period.inProgress')}</p>}
        </div>
        <div className="flex flex-col items-end gap-2">
          <PeriodControls />
          <div className="no-print flex items-center gap-2">
            {report.dataUpdatedAt > 0 && <DataAge at={report.dataUpdatedAt} />}
            <IconButton
              icon={
                <RefreshCw aria-hidden="true" className={report.isFetching ? 'animate-spin' : undefined} />
              }
              label={t('common.actions.refresh')}
              variant="secondary"
              onClick={() => void report.refetch()}
            />
            <Button variant="secondary" icon={<Printer aria-hidden="true" />} onClick={() => window.print()}>
              {t('common.actions.print')}
            </Button>
          </div>
        </div>
      </header>

      {report.isPending ? (
        <div className="grid flex-1 place-items-center py-24 text-primary">
          <Spinner size="lg" label={t('common.state.loading')} />
        </div>
      ) : report.isError ? (
        <EmptyState
          size="lg"
          icon={ChartColumn}
          title={t('report.loadError')}
          description={describeError(report.error)}
          action={<Button onClick={() => void report.refetch()}>{t('common.actions.retry')}</Button>}
        />
      ) : (
        <>
          <KpiSection
            kpi={report.data.kpi}
            inProgress={inProgress}
            gateWaitMeasured={hasGateWaitSample(report.data.visits, period)}
          />
          <HourlyChart hourly={report.data.hourly} now={now} />
          <MoneySection kpi={report.data.kpi} suppliers={report.data.suppliers} />
          <SupplierTable rows={report.data.suppliers} />
          <div className="grid gap-4 xl:grid-cols-[minmax(0,3fr)_minmax(360px,2fr)]">
            <TurnaroundCard visits={report.data.visits} />
            <IntegrationPanel date={date} shiftId={shiftId} />
          </div>
          <VisitsTable visits={report.data.visits} />
          {plantModel && <p className="text-sm text-ink-subtle">{t('report.simulationHint')}</p>}
        </>
      )}
    </div>
  );
}
