/**
 * Заезды по часам: столбцы «до внедрения» (аудит) и «сегодня, факт», линии «сегодня, по записи» и
 * «сколько успевают весы». Над графиком — вывод одной фразой (пик «до» против пропускной способности весов
 * и пик сегодня), легенда со словами и единица оси — «машин в час». Будущие часы смены без столбцов «факт».
 *
 * Цвета проверены валидатором палитры (CVD, контраст) для светлой и тёмной темы; «до внедрения» —
 * намеренно серый фон для сравнения. Для тех, кто не различает цвета, есть таблица под графиком.
 */
import { HOUR, type HourlyPointDTO } from '@tz/shared';
import {
  Bar,
  CartesianGrid,
  ComposedChart,
  Line,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { useT } from '@/lib/i18n';
import { useTheme } from '@/lib/theme';
import { useFormat } from '@/lib/useFormat';
import { Card, CardHeader } from '@/ui';
import { hourlyTakeaway } from './kpiView';

const COLORS = {
  light: {
    baseline: '#9AA8B8',
    actual: '#1F5FAE',
    planned: '#A86F00',
    capacity: '#44546A',
    grid: '#D6DFEA',
    text: '#44546A',
    now: '#0B1B2E',
  },
  dark: {
    baseline: '#5B6B80',
    actual: '#5B95E0',
    planned: '#A97A0A',
    capacity: '#B3C1D1',
    grid: '#22395A',
    text: '#B3C1D1',
    now: '#E6EDF5',
  },
} as const;

type Series = 'baseline' | 'actual' | 'planned' | 'capacity';

interface ChartRow {
  hour: number;
  label: string;
  baseline: number;
  planned: number;
  /** null — час ещё не наступил. */
  actual: number | null;
  capacity: number;
}

/** Легенда словами: столбец, линия или пунктир — чтобы не путать «план» и «пропускную способность». */
function Legend({ colors }: { colors: (typeof COLORS)['light' | 'dark'] }) {
  const t = useT();
  const items: ReadonlyArray<{ key: Series; shape: 'bar' | 'line' | 'dash' }> = [
    { key: 'baseline', shape: 'bar' },
    { key: 'actual', shape: 'bar' },
    { key: 'planned', shape: 'line' },
    { key: 'capacity', shape: 'dash' },
  ];
  return (
    <ul className="flex flex-wrap gap-x-5 gap-y-1.5 text-sm text-ink">
      {items.map((item) => (
        <li key={item.key} className="flex items-center gap-2">
          <svg aria-hidden="true" width="22" height="12" className="shrink-0">
            {item.shape === 'bar' ? (
              <rect x="5" y="0" width="12" height="12" rx="2" fill={colors[item.key]} />
            ) : (
              <line
                x1="0"
                y1="6"
                x2="22"
                y2="6"
                stroke={colors[item.key]}
                strokeWidth="2.5"
                strokeDasharray={item.shape === 'dash' ? '5 3' : undefined}
              />
            )}
          </svg>
          {t(`report.hourly.${item.key}`)}
        </li>
      ))}
    </ul>
  );
}

function Takeaway({ hourly }: { hourly: readonly HourlyPointDTO[] }) {
  const t = useT();
  const f = useFormat();
  const { baselinePeak, capacity, actualPeak } = hourlyTakeaway(hourly);
  return (
    <div className="mb-3 flex flex-col gap-1 text-ink">
      {baselinePeak && capacity !== null && (
        <p>
          {t('report.hourly.takeawayBefore', {
            hour: f.time(baselinePeak.hour),
            peak: f.number(baselinePeak.value, 0),
            capacity: f.number(capacity, 1),
          })}
        </p>
      )}
      {actualPeak && (
        <p className="font-semibold">
          {t('report.hourly.takeawayToday', {
            hour: f.time(actualPeak.hour),
            peak: f.number(actualPeak.value, 0),
          })}
        </p>
      )}
    </div>
  );
}

function HourlyTable({ rows }: { rows: readonly ChartRow[] }) {
  const t = useT();
  const f = useFormat();
  const cell = (value: number | null) => (value === null ? '—' : f.number(value, 1));
  return (
    <details className="no-print mt-3 text-sm">
      <summary className="cursor-pointer font-semibold text-primary-ink">{t('report.hourly.table')}</summary>
      <div className="mt-2 overflow-x-auto">
        <table className="w-full text-right">
          <thead className="text-xs uppercase text-ink-muted">
            <tr>
              <th scope="col" className="py-1 text-left">
                {t('report.hourly.hour')}
              </th>
              <th scope="col" className="py-1">
                {t('report.hourly.baseline')}
              </th>
              <th scope="col" className="py-1">
                {t('report.hourly.actual')}
              </th>
              <th scope="col" className="py-1">
                {t('report.hourly.planned')}
              </th>
              <th scope="col" className="py-1">
                {t('report.hourly.capacity')}
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line font-mono">
            {rows.map((row) => (
              <tr key={row.label}>
                <th scope="row" className="py-1 text-left font-normal">
                  {row.label}
                </th>
                <td className="py-1">{cell(row.baseline)}</td>
                <td className="py-1">{cell(row.actual)}</td>
                <td className="py-1">{cell(row.planned)}</td>
                <td className="py-1">{cell(row.capacity)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </details>
  );
}

export interface HourlyChartProps {
  hourly: readonly HourlyPointDTO[];
  /** Время завода — будущие часы без «факта», вертикаль «сейчас». */
  now: number;
}

export function HourlyChart({ hourly, now }: HourlyChartProps) {
  const t = useT();
  const f = useFormat();
  const { resolved } = useTheme();
  const colors = COLORS[resolved];
  const rows: ChartRow[] = hourly.map((point) => ({
    hour: point.hour,
    label: f.time(point.hour),
    baseline: point.baseline,
    planned: point.planned,
    actual: point.hour <= now ? point.actual : null,
    capacity: point.capacity,
  }));
  const current = rows.find((row) => row.hour <= now && now < row.hour + HOUR);
  const names: Record<Series, string> = {
    baseline: t('report.hourly.baseline'),
    actual: t('report.hourly.actual'),
    planned: t('report.hourly.planned'),
    capacity: t('report.hourly.capacity'),
  };
  const tooltipStyle = {
    background: 'var(--color-surface)',
    border: '1px solid var(--color-line)',
    borderRadius: 12,
    color: 'var(--color-ink)',
    boxShadow: 'var(--shadow-raised)',
  };

  return (
    <Card as="section" aria-labelledby="report-hourly-title" className="print-avoid-break">
      <CardHeader className="mb-2" title={<span id="report-hourly-title">{t('report.hourly.title')}</span>} />
      <Takeaway hourly={hourly} />
      <Legend colors={colors} />
      <div role="img" aria-label={t('report.hourly.alt')} className="mt-2 h-80 w-full">
        <ResponsiveContainer width="100%" height="100%">
          <ComposedChart
            data={rows}
            margin={{ top: 16, right: 8, bottom: 0, left: 8 }}
            barGap={2}
            barCategoryGap="18%"
          >
            <CartesianGrid vertical={false} stroke={colors.grid} />
            <XAxis
              dataKey="label"
              tick={{ fill: colors.text, fontSize: 12 }}
              tickLine={false}
              axisLine={{ stroke: colors.grid }}
            />
            <YAxis
              allowDecimals={false}
              tick={{ fill: colors.text, fontSize: 12 }}
              tickLine={false}
              axisLine={false}
              width={52}
              label={{
                value: t('report.hourly.yAxis'),
                angle: -90,
                position: 'insideLeft',
                fill: colors.text,
                fontSize: 12,
                style: { textAnchor: 'middle' },
              }}
            />
            <Tooltip
              contentStyle={tooltipStyle}
              labelStyle={{ fontWeight: 700 }}
              cursor={{ fill: 'var(--color-surface-2)' }}
              formatter={(value, name) => [
                typeof value === 'number' ? t('report.hourly.value', { value: f.number(value, 1) }) : '—',
                names[name as Series] ?? String(name),
              ]}
            />
            {current && (
              <ReferenceLine
                x={current.label}
                stroke={colors.now}
                strokeDasharray="2 3"
                label={{ value: t('report.hourly.now'), position: 'top', fill: colors.now, fontSize: 12 }}
              />
            )}
            <Bar dataKey="baseline" fill={colors.baseline} radius={[4, 4, 0, 0]} isAnimationActive={false} />
            <Bar dataKey="actual" fill={colors.actual} radius={[4, 4, 0, 0]} isAnimationActive={false} />
            <Line
              dataKey="planned"
              type="monotone"
              stroke={colors.planned}
              strokeWidth={2}
              dot={{ r: 3, fill: colors.planned, strokeWidth: 0 }}
              isAnimationActive={false}
            />
            <Line
              dataKey="capacity"
              type="stepAfter"
              stroke={colors.capacity}
              strokeWidth={2}
              strokeDasharray="6 4"
              dot={false}
              isAnimationActive={false}
            />
          </ComposedChart>
        </ResponsiveContainer>
      </div>
      <HourlyTable rows={rows} />
    </Card>
  );
}
