/**
 * Отчёты: смена против базовой линии аудита (KPI, почасовой график с пропускной способностью,
 * рейсы, таблица поставщиков с CUSUM и переплатой), CSV для Excel и живой снимок для дашборда.
 * Определения показателей — domain/kpi (те же, что обещаны жюри и пилоту).
 */
import type { DashboardSnapshot, KpiDTO, ShiftReport, SupplierReportRow, VisitDTO } from '@tz/shared';
import { DAY, HOUR, MINUTE, formatHm, formatPhone, formatPlate, parseHm, parseLocalDate, startOfLocalDay } from '@tz/shared';
import { AppError } from '../core/errors';
import { toMaterialDTO } from '../db/mappers';
import { materialsRepo, supplierStatsRepo, suppliersRepo, visitsRepo } from '../db/repos';
import type { VisitRow } from '../db/types';
import { baselineFromSettings, computeHourly, computeKpi } from '../domain/kpi';
import { slotCapacity } from '../domain/slots';
import type { AlertService } from './alerts';
import type { BookingService } from './booking';
import type { ClockService } from './clock';
import type { ServiceContext } from './context';
import type { DecisionLog } from './decisions';
import type { GateService } from './gate';
import type { SettingsService } from './settings';
import type { StockService } from './stock';
import type { VisitStore } from './visit-store';
import type { WeighingService } from './weighing';
import { CUSUM_REFERENCE } from './weight-check';

export interface ReportPeriod {
  readonly from: number;
  readonly to: number;
}

/** События визита могут выходить за границы смены: берём строки с запасом, KPI сам фильтрует по времени. */
const ROWS_MARGIN_MS = 12 * HOUR;

export class ReportService {
  constructor(
    private readonly ctx: ServiceContext,
    private readonly settings: SettingsService,
    private readonly visits: VisitStore,
    private readonly stock: StockService,
    private readonly booking: BookingService,
    private readonly gate: GateService,
    private readonly weighing: WeighingService,
    private readonly alerts: AlertService,
    private readonly decisions: DecisionLog,
    private readonly clock: ClockService,
  ) {}

  /** Границы смены дня; без shiftId — сутки целиком (00:00–24:00 по заводу). */
  period(date: string, shiftId?: string): ReportPeriod {
    const settings = this.settings.get();
    const dayStart = parseLocalDate(date, settings.utcOffsetMin);
    if (shiftId === undefined || shiftId === '') return { from: dayStart, to: dayStart + DAY };
    const shift = settings.shifts.find((s) => s.id === shiftId);
    if (!shift) throw new AppError('validation', `Unknown shift ${shiftId}`);
    const from = dayStart + parseHm(shift.start) * MINUTE;
    let to = dayStart + parseHm(shift.end) * MINUTE;
    if (to <= from) to += DAY;
    return { from, to };
  }

  shift(date: string, shiftId?: string): ShiftReport {
    const period = this.period(date, shiftId);
    const rows = visitsRepo.listByRange(this.ctx.db, period.from - ROWS_MARGIN_MS, period.to + ROWS_MARGIN_MS);
    const inPeriod = rows.filter((r) => belongsTo(r, period));
    const settings = this.settings.get();
    const visits = this.visits.dtos(inPeriod);
    return {
      kpi: this.kpiOf(rows, period),
      hourly: computeHourly({
        from: period.from,
        to: period.to,
        utcOffsetMin: settings.utcOffsetMin,
        rows,
        baseline: baselineFromSettings(settings),
        slotCapacity: slotCapacity(settings, this.ctx.params.slots).total,
        slotMinutes: settings.slotMinutes,
      }),
      visits,
      suppliers: this.supplierTable(visits, period),
    };
  }

  /** Рейсы смены для Excel: «;» и BOM — так русский Excel открывает файл без мастера импорта. */
  shiftCsv(date: string, shiftId?: string): string {
    const report = this.shift(date, shiftId);
    const offset = this.settings.get().utcOffsetMin;
    const materials = new Map(materialsRepo.list(this.ctx.db).map((m) => [m.id, m.nameRu]));
    const time = (ms: number | null) => (ms === null ? '' : formatHm(ms, offset));
    const minutes = (a: number | null, b: number | null) => (a === null || b === null ? '' : Math.round((b - a) / MINUTE));
    const header = [
      'Рейс', 'Статус', 'Направление', 'Канал', 'Госномер', 'Водитель', 'Телефон', 'Материал', 'Контрагент',
      'Окно', 'Приезд', 'Въезд', 'Выезд', 'Ожидание у ворот, мин', 'На заводе, мин',
      'Первое, кг', 'Второе, кг', 'Нетто, кг', 'По накладной, кг', 'Разница, кг', 'Разница, %', 'Вердикт',
    ];
    const lines = report.visits.map((v) => [
      v.number, v.status, v.direction, v.channel, formatPlate(v.plate), v.driverName, formatPhone(v.driverPhone),
      materials.get(v.materialId) ?? v.materialId, v.supplierName ?? '',
      v.slotStart === null ? '' : `${time(v.slotStart)}–${time(v.slotEnd)}`,
      time(v.times.arrivedAt), time(v.times.gateInAt), time(v.times.gateOutAt),
      minutes(v.times.arrivedAt ?? v.times.gateInAt, v.times.weigh1At), minutes(v.times.gateInAt, v.times.gateOutAt),
      v.weights.firstKg ?? '', v.weights.secondKg ?? '', v.weights.netKg ?? '', v.declaredNetKg ?? '',
      v.weights.diffKg === null ? '' : Math.round(v.weights.diffKg),
      v.weights.diffPct === null ? '' : Number(v.weights.diffPct.toFixed(2)), v.weights.verdict ?? '',
    ]);
    return `﻿${[header, ...lines].map((cells) => cells.map(csvCell).join(';')).join('\r\n')}\r\n`;
  }

  /** Живой снимок для экрана диспетчера и схемы завода. */
  snapshot(): DashboardSnapshot {
    const now = this.ctx.clock.now();
    const dayStart = startOfLocalDay(now, this.settings.get().utcOffsetMin);
    const today = { from: dayStart, to: dayStart + DAY };
    const rows = visitsRepo.listByRange(this.ctx.db, today.from - ROWS_MARGIN_MS, today.to);
    const visible = mergeById(
      rows.filter((r) => belongsTo(r, today)),
      visitsRepo.listActive(this.ctx.db).filter((v) => (v.slotStart ?? v.createdAt) < today.to),
    );
    return {
      clock: this.clock.dto(),
      kpi: this.kpiOf(rows, today),
      visits: this.visits.dtos(visible),
      alerts: this.alerts.list('open'),
      decisions: this.decisions.list({ since: dayStart, limit: 50 }),
      stock: this.stock.forecasts(),
      materials: materialsRepo.list(this.ctx.db).map(toMaterialDTO),
      gates: this.gate.states(),
      scales: this.weighing.states(),
      slots: this.booking.dayOverview(now),
    };
  }

  private kpiOf(rows: readonly VisitRow[], period: ReportPeriod): KpiDTO {
    const settings = this.settings.get();
    return computeKpi(
      {
        from: period.from,
        to: period.to,
        now: this.ctx.clock.now(),
        utcOffsetMin: settings.utcOffsetMin,
        rows,
        baseline: baselineFromSettings(settings),
        weighbridgeCount: settings.weighbridgeCount,
        weighMinutes: settings.weighMinutes,
      },
      this.ctx.params.kpi,
    );
  }

  /**
   * Поставщики за период: сколько заявлено и принято, расхождение и переплата в ₸.
   * CUSUM — текущее накопление, переведённое в % от заявленного (S·σ), флаг — была тревога.
   */
  private supplierTable(visits: readonly VisitDTO[], period: ReportPeriod): SupplierReportRow[] {
    const prices = new Map(materialsRepo.list(this.ctx.db).map((m) => [m.id, m.priceKztPerT]));
    const stats = supplierStatsRepo.list(this.ctx.db);
    const openBias = new Set(
      this.alerts
        .list('open')
        .filter((a) => a.type === 'supplier_bias' && a.supplierId !== null)
        .map((a) => a.supplierId!),
    );
    const weighed = visits.filter(
      (v) =>
        v.direction === 'inbound' &&
        v.supplierId !== null &&
        v.weights.netKg !== null &&
        v.declaredNetKg !== null &&
        v.times.weigh2At !== null &&
        v.times.weigh2At >= period.from &&
        v.times.weigh2At < period.to,
    );
    const bySupplier = new Map<string, VisitDTO[]>();
    for (const v of weighed) bySupplier.set(v.supplierId!, [...(bySupplier.get(v.supplierId!) ?? []), v]);
    return [...bySupplier.entries()]
      .map(([supplierId, list]) => {
        const declaredKg = sum(list.map((v) => v.declaredNetKg!));
        const netKg = sum(list.map((v) => v.weights.netKg!));
        const diffKg = declaredKg - netKg;
        const own = stats.filter((s) => s.supplierId === supplierId);
        const cusumSigma = Math.max(0, ...own.map((s) => s.cusum));
        const alarmed = own.some((s) => s.lastAlarmAt !== null && s.lastAlarmAt >= period.from);
        return {
          supplierId,
          name: list[0]!.supplierName ?? suppliersRepo.getById(this.ctx.db, supplierId)?.name ?? supplierId,
          trips: list.length,
          declaredKg: Math.round(declaredKg),
          netKg: Math.round(netKg),
          diffKg: Math.round(diffKg),
          diffPct: declaredKg > 0 ? Math.round((diffKg / declaredKg) * 10000) / 100 : 0,
          cusum: Math.round(cusumSigma * CUSUM_REFERENCE.sigma * 10000) / 100,
          flagged: alarmed || openBias.has(supplierId),
          overpaymentKzt: Math.round(
            sum(list.map((v) => (Math.max(0, v.weights.diffKg ?? 0) / 1000) * (prices.get(v.materialId) ?? 0))),
          ),
        };
      })
      .sort((a, b) => Number(b.flagged) - Number(a.flagged) || b.overpaymentKzt - a.overpaymentKzt);
  }
}

/** Визит относится к периоду: окно, въезд или запись попали в него. */
function belongsTo(v: VisitRow, p: ReportPeriod): boolean {
  const key = v.slotStart ?? v.gateInAt ?? v.createdAt;
  const inside = (t: number | null) => t !== null && t >= p.from && t < p.to;
  return inside(key) || inside(v.gateInAt) || inside(v.gateOutAt);
}

function mergeById(a: readonly VisitRow[], b: readonly VisitRow[]): VisitRow[] {
  const seen = new Set(a.map((v) => v.id));
  return [...a, ...b.filter((v) => !seen.has(v.id))];
}

function sum(values: readonly number[]): number {
  return values.reduce((acc, x) => acc + x, 0);
}

/** Первый символ, с которого Excel и LibreOffice читают ячейку как формулу (включая полноширинные). */
const FORMULA_START = /^[=+\-@\t\r＝＋－＠]/;

/**
 * Ячейка CSV. Строка, похожая на формулу (имя водителя «=HYPERLINK(…)», телефон «+7 701…»),
 * получает апостроф: Excel покажет её текстом и ничего не выполнит, а «+» телефона не потеряется.
 * Числа (веса, минуты, проценты) не трогаем — в Excel они должны остаться числами.
 */
export function csvCell(value: string | number): string {
  const text = typeof value === 'string' && FORMULA_START.test(value) ? `'${value}` : String(value);
  return /[";\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}
