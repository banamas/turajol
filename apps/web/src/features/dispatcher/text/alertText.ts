/**
 * Текст тревоги для людей (docs/DATA_PRINCIPLES.md §5): что случилось и чем грозит —
 * «Привёз 28 800 кг — на 1 200 кг меньше, чем в накладной (30 000 кг); допуск 300 кг. Переплата ≈19 200 ₸.»
 *
 * Параметры берём из тревоги, а недостающие — из визита и прогноза склада в снимке.
 * Если данных всё равно не хватает — простой текст без цифр (alerts.<type>.plain), но никогда «{net}».
 */
import { HOUR, MINUTE, type AlertDTO, type AlertType, type MaterialDTO, type StockForecastDTO, type VisitDTO } from '@tz/shared';
import { useCallback } from 'react';
import { lateRisk } from '@/features/map/trucks/style';
import { useBootstrap } from '@/lib/bootstrap';
import { useT, type TFunction } from '@/lib/i18n';
import type { Formatter } from '@/lib/format';
import { usePlantNow } from '@/lib/store';
import { useFormat } from '@/lib/useFormat';
import { useDispatcherData } from '../data/snapshot';
import { allKnown, firstKnown, numParam, strParam } from './params';

export interface AlertText {
  readonly title: string;
  readonly text: string;
}

export interface AlertContext {
  readonly t: TFunction;
  readonly f: Formatter;
  readonly now: number;
  readonly visit: VisitDTO | undefined;
  readonly material: MaterialDTO | undefined;
  readonly forecast: StockForecastDTO | undefined;
  readonly materialName: (id: string) => string;
  readonly supplierName: (id: string) => string;
  /** Порог планировщика: от него риск опоздания «высокий». */
  readonly lateThreshold: number;
  /** Название точки завода (весы, КПП) на текущем языке; нет — тексты без названия. */
  readonly pointName?: (id: string) => string;
}

type Builder = (alert: AlertDTO, ctx: AlertContext) => string;

/** Подробный текст, если известны все значения, иначе — простой. */
function detailed(type: AlertType, ctx: AlertContext, values: Record<string, string | null>): string {
  return allKnown(values) ? ctx.t(`alerts.${type}.text`, values) : ctx.t(`alerts.${type}.plain`);
}

function fmt(value: number | null, format: (value: number) => string): string | null {
  return value === null ? null : format(value);
}

function slotWindow(ctx: AlertContext, alert: AlertDTO): string | null {
  const start = firstKnown(numParam(alert.params, 'slotStart'), ctx.visit?.slotStart);
  const end = firstKnown(numParam(alert.params, 'slotEnd'), ctx.visit?.slotEnd);
  return start !== null && end !== null ? ctx.f.window(start, end) : null;
}

/** Переплата за недовес, если сервер её не посчитал: недовес × цена материала. */
function lossKzt(shortfallKg: number | null, ctx: AlertContext): number | null {
  if (shortfallKg === null || shortfallKg <= 0 || !ctx.material) return null;
  return (shortfallKg / 1000) * ctx.material.priceKztPerT;
}

const weightDiscrepancy: Builder = (alert, ctx) => {
  const p = alert.params;
  const w = ctx.visit?.weights;
  const net = firstKnown(numParam(p, 'netKg'), w?.netKg);
  const declared = firstKnown(numParam(p, 'declaredKg'), ctx.visit?.declaredNetKg);
  const diffKg = firstKnown(numParam(p, 'diffKg'), w?.diffKg);
  // diffKg = накладная − нетто: больше нуля — привёз меньше, чем написано (переплата).
  const values = {
    net: fmt(net, ctx.f.kg),
    declared: fmt(declared, ctx.f.kg),
    diff: fmt(diffKg, (kg) => ctx.f.kg(Math.abs(kg))),
    tolerance: fmt(firstKnown(numParam(p, 'toleranceKg'), w?.toleranceKg), ctx.f.kg),
  };
  const text = !allKnown(values)
    ? ctx.t('alerts.weight_discrepancy.plain')
    : ctx.t(diffKg !== null && diffKg < 0 ? 'alerts.weight_discrepancy.textOver' : 'alerts.weight_discrepancy.text', values);
  const kzt = firstKnown(numParam(p, 'kzt'), lossKzt(diffKg, ctx));
  return kzt !== null && kzt > 0 ? `${text} ${ctx.t('alerts.weight_discrepancy.loss', { kzt: ctx.f.kzt(kzt) })}` : text;
};

const tareAnomaly: Builder = (alert, ctx) => {
  const tare = numParam(alert.params, 'tareKg');
  const median = numParam(alert.params, 'medianKg');
  const delta = firstKnown(numParam(alert.params, 'deltaKg'), tare !== null && median !== null ? tare - median : null);
  return detailed('tare_anomaly', ctx, {
    tare: fmt(tare, ctx.f.kg),
    median: fmt(median, ctx.f.kg),
    delta: fmt(delta, ctx.f.kgSigned),
  });
};

const supplierBias: Builder = (alert, ctx) => {
  const p = alert.params;
  const trips = numParam(p, 'trips');
  const text = detailed('supplier_bias', ctx, {
    supplier: alert.supplierId ? ctx.supplierName(alert.supplierId) : null,
    shift: fmt(numParam(p, 'shiftPct'), (pct) => ctx.f.percent(pct, 1)),
    trips: trips === null ? null : ctx.t('alerts.trips', { count: trips }),
  });
  const kgLost = numParam(p, 'kgLost');
  const kzt = firstKnown(numParam(p, 'kzt'), lossKzt(kgLost, ctx));
  if (kgLost === null || kgLost <= 0 || kzt === null) return text;
  return `${text} ${ctx.t('alerts.supplier_bias.loss', { tonnes: ctx.f.kgAsTonnes(kgLost, 1), kzt: ctx.f.kzt(kzt) })}`;
};

/** «10:20–10:40», если известно окно прогноза, иначе «10:31». */
function arrival(ctx: AlertContext, alert: AlertDTO): string | null {
  const eta = ctx.visit?.eta;
  if (eta && eta.p10At !== null && eta.p90At !== null) return ctx.f.window(eta.p10At, eta.p90At);
  return fmt(firstKnown(numParam(alert.params, 'etaAt'), eta?.at), ctx.f.time);
}

const lateRiskText: Builder = (alert, ctx) => {
  const pLate = firstKnown(numParam(alert.params, 'pLate'), ctx.visit?.eta.pLate);
  return detailed('late_risk', ctx, {
    eta: arrival(ctx, alert),
    risk: pLate === null ? null : ctx.t(`dispatcher.risk.${lateRisk(pLate, ctx.lateThreshold)}`),
    window: slotWindow(ctx, alert),
  });
};

const stoppedVehicle: Builder = (alert, ctx) =>
  detailed('stopped_vehicle', ctx, {
    duration: fmt(numParam(alert.params, 'stoppedMin'), ctx.f.minutes),
    distance: fmt(
      firstKnown(numParam(alert.params, 'distanceKm'), ctx.visit?.eta.distanceKm),
      (km) => `${ctx.f.number(km)} ${ctx.t('common.units.km')}`,
    ),
  });

const unknownPlate: Builder = (alert, ctx) => {
  const plate = firstKnown(alert.plate, strParam(alert.params, 'plate'));
  return detailed('unknown_plate', ctx, { plate: plate === null ? null : ctx.f.plate(plate) });
};

const lowConfidenceRead: Builder = (alert, ctx) => {
  const confidence = numParam(alert.params, 'confidence');
  return detailed('low_confidence_read', ctx, {
    raw: firstKnown(strParam(alert.params, 'raw'), alert.plate),
    // Уверенность приходит долей 0..1 (как в PlateReadDTO).
    confidence: fmt(confidence, (c) => ctx.f.percent(c <= 1 ? c * 100 : c)),
  });
};

function materialLabel(alert: AlertDTO, ctx: AlertContext): string | null {
  return alert.materialId ? ctx.materialName(alert.materialId) : null;
}

const stockLow: Builder = (alert, ctx) => {
  const material = materialLabel(alert, ctx);
  const hours = firstKnown(numParam(alert.params, 'hoursToMin'), ctx.forecast?.hoursToMin);
  const stock = firstKnown(numParam(alert.params, 'stockT'), ctx.material?.stockT);
  const values = { material, hours: fmt(hours, (h) => ctx.f.duration(h * HOUR)), stock: fmt(stock, (x) => ctx.f.tonnes(x)) };
  if (allKnown(values)) return ctx.t('alerts.stock_low.text', values);
  return material ? ctx.t('alerts.stock_low.textMaterial', { material }) : ctx.t('alerts.stock_low.plain');
};

const siloFull: Builder = (alert, ctx) => {
  const material = materialLabel(alert, ctx);
  const hours = firstKnown(numParam(alert.params, 'hoursToFull'), ctx.forecast?.hoursToFull);
  const values = { material, hours: fmt(hours, (h) => ctx.f.duration(h * HOUR)) };
  if (allKnown(values)) return ctx.t('alerts.silo_full.text', values);
  return material ? ctx.t('alerts.silo_full.textMaterial', { material }) : ctx.t('alerts.silo_full.plain');
};

const noShow: Builder = (alert, ctx) => detailed('no_show', ctx, { window: slotWindow(ctx, alert) });

const callExpired: Builder = (alert, ctx) =>
  detailed('call_expired', ctx, {
    time: fmt(firstKnown(numParam(alert.params, 'calledAt'), ctx.visit?.times.calledAt), ctx.f.time),
  });

const overstay: Builder = (alert, ctx) => {
  const gateInAt = ctx.visit?.times.gateInAt ?? null;
  const minutes = firstKnown(numParam(alert.params, 'onSiteMin'), gateInAt === null ? null : (ctx.now - gateInAt) / MINUTE);
  return detailed('overstay', ctx, { duration: fmt(minutes, ctx.f.minutes) });
};

/** Сервер (services/weight-check) пишет grossKg, maxGrossKg, overloadKg. */
const overload: Builder = (alert, ctx) => {
  const gross = numParam(alert.params, 'grossKg');
  const limit = numParam(alert.params, 'maxGrossKg');
  const over = firstKnown(numParam(alert.params, 'overloadKg'), gross !== null && limit !== null ? gross - limit : null);
  return detailed('overload', ctx, { gross: fmt(gross, ctx.f.kg), limit: fmt(limit, ctx.f.kg), over: fmt(over, ctx.f.kg) });
};

const manualWeight: Builder = (alert, ctx) =>
  detailed('manual_weight', ctx, {
    kg: fmt(firstKnown(numParam(alert.params, 'kg'), numParam(alert.params, 'manualKg')), ctx.f.kg),
  });

function scaleLabel(alert: AlertDTO, ctx: AlertContext, param: string): string | null {
  const id = strParam(alert.params, param);
  return id === null || !ctx.pointName ? null : ctx.pointName(id);
}

/**
 * Колесо на краю весов: какие весы, что сказать водителю и ушла ли ему подсказка.
 * Подсказку сервер шлёт, только если знает, чья машина на платформе (driverNotified).
 */
const platformBeam: Builder = (alert, ctx) => {
  const beam = strParam(alert.params, 'beam');
  const values = {
    scale: scaleLabel(alert, ctx, 'scaleId'),
    hint: beam === null ? null : ctx.t(beam === 'exit' ? 'alerts.platform_beam.back' : 'alerts.platform_beam.forward'),
  };
  if (!allKnown(values)) return ctx.t('alerts.platform_beam.plain');
  const notified = alert.params.driverNotified !== false;
  return ctx.t(notified ? 'alerts.platform_beam.text' : 'alerts.platform_beam.textNoDriver', values);
};

/** Весы без связи: куда ушла очередь и что с машиной на платформе. */
const scaleOffline: Builder = (alert, ctx) => {
  const scale = scaleLabel(alert, ctx, 'scaleId');
  const target = scaleLabel(alert, ctx, 'toScaleId');
  const rerouted = numParam(alert.params, 'rerouted') ?? 0;
  if (scale === null) return ctx.t('alerts.scale_offline.plain');
  const text =
    target === null
      ? ctx.t('alerts.scale_offline.textNoTarget', { scale })
      : rerouted > 0
        ? ctx.t('alerts.scale_offline.text', { scale, target, trucks: ctx.t('alerts.trucks', { count: rerouted }) })
        : ctx.t('alerts.scale_offline.textEmpty', { scale, target });
  const plate = firstKnown(strParam(alert.params, 'onPlatformPlate'), alert.plate);
  return plate === null ? text : `${text} ${ctx.t('alerts.scale_offline.onPlatform', { plate: ctx.f.plate(plate) })}`;
};

/** Тексты без параметров: всё сказано в самом типе тревоги. */
const fixed =
  (type: AlertType): Builder =>
  (_alert, ctx) =>
    ctx.t(`alerts.${type}.text`);

const BUILDERS: Readonly<Record<AlertType, Builder>> = {
  weight_discrepancy: weightDiscrepancy,
  tare_anomaly: tareAnomaly,
  supplier_bias: supplierBias,
  late_risk: lateRiskText,
  breakdown: fixed('breakdown'),
  stopped_vehicle: stoppedVehicle,
  unknown_plate: unknownPlate,
  low_confidence_read: lowConfidenceRead,
  stock_low: stockLow,
  silo_full: siloFull,
  no_show: noShow,
  call_expired: callExpired,
  overstay,
  overload,
  manual_weight: manualWeight,
  reweigh_request: fixed('reweigh_request'),
  platform_beam: platformBeam,
  scale_offline: scaleOffline,
};

/** Подробности тревоги — чистая функция, чтобы проверять тексты тестами без React. */
export function alertDetails(alert: AlertDTO, ctx: AlertContext): string {
  return BUILDERS[alert.type](alert, ctx);
}

/** (alert) → { title, text } на текущем языке. */
export function useAlertText(): (alert: AlertDTO) => AlertText {
  const t = useT();
  const f = useFormat();
  const now = usePlantNow(30_000);
  const { material, materialName, supplierName, pointName, settings } = useBootstrap();
  const { visitById, forecastOf, snapshot } = useDispatcherData();

  return useCallback(
    (alert: AlertDTO): AlertText => {
      const materialId = alert.materialId ?? (alert.visitId ? visitById(alert.visitId)?.materialId : undefined) ?? null;
      // Свежий остаток — из снимка (bootstrap грузится один раз и остаток в нём не обновляется).
      const liveMaterial = materialId ? (snapshot.materials.find((m) => m.id === materialId) ?? material(materialId)) : undefined;
      const ctx: AlertContext = {
        t,
        f,
        now,
        visit: alert.visitId ? visitById(alert.visitId) : undefined,
        material: liveMaterial,
        forecast: materialId ? forecastOf(materialId) : undefined,
        materialName,
        supplierName,
        lateThreshold: settings.pLateThreshold,
        pointName: (id) => pointName(id),
      };
      return { title: t(`alerts.${alert.type}.title`), text: alertDetails(alert, ctx) };
    },
    [t, f, now, material, materialName, supplierName, pointName, settings.pLateThreshold, visitById, forecastOf, snapshot.materials],
  );
}
