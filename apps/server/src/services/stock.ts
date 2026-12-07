/**
 * Склад: расход сырья и выпуск цемента по времени, приход и отгрузка по взвешиваниям,
 * прогноз запаса с ожидаемыми машинами (domain/stock) и срочность материала 0..1,
 * которую используют запись на окна и ИИ-планировщик.
 */
import type { StockForecastDTO, VisitStatus } from '@tz/shared';
import { DAY, isOnSiteStatus } from '@tz/shared';
import { notFound } from '../core/errors';
import { materialsRepo, stockMovementsRepo, vehiclesRepo, visitsRepo, waybillsRepo } from '../db/repos';
import type { MaterialRow, VisitRow } from '../db/types';
import { forecastStock, type ExpectedTruck } from '../domain/stock';
import { Z_P90 } from '../domain/stats';
import { alertKey, type AlertService } from './alerts';
import type { ServiceContext } from './context';

/** Прогноз пересчитывается не чаще (виртуальное время), если ничего не менялось. */
const FORECAST_TTL_MS = 60_000;
/** Неопределённость прибытия машины в пути, если окно прогноза неизвестно (σ логарифма). */
const DEFAULT_EN_ROUTE_SIGMA = 0.3;
/** Тревога о дефиците снимается, когда срочность опустилась ниже (гистерезис). */
const ALERT_CLEAR_URGENCY = 0.35;

interface ForecastCache {
  at: number;
  list: StockForecastDTO[];
  urgency: Map<string, number>;
}

export class StockService {
  private cache: ForecastCache | null = null;

  constructor(
    private readonly ctx: ServiceContext,
    private readonly alerts: AlertService,
  ) {
    const invalidate = () => {
      this.cache = null;
    };
    ctx.bus.on('visit.changed', invalidate);
    ctx.bus.on('stock.changed', invalidate);
    ctx.bus.on('demo.reset', invalidate);
  }

  /** Фоновая задача: расход/выпуск за прошедшее виртуальное время, затем прогноз и тревоги. */
  tick(dtMs: number): void {
    if (dtMs > 0) this.applyProduction(dtMs);
    this.cache = null;
    this.checkAlerts(this.forecasts());
  }

  forecasts(): StockForecastDTO[] {
    return this.current().list;
  }

  /** Срочность материала 0..1; неизвестный материал — 0. */
  urgency(materialId: string): number {
    return this.current().urgency.get(materialId) ?? 0;
  }

  urgencyMap(): ReadonlyMap<string, number> {
    return this.current().urgency;
  }

  /** Приход сырья или отгрузка цемента по второму взвешиванию. */
  recordWeighing(visit: Pick<VisitRow, 'id' | 'materialId' | 'direction'>, netKg: number): void {
    const deltaT = ((visit.direction === 'inbound' ? 1 : -1) * netKg) / 1000;
    this.move(visit.materialId, deltaT, visit.direction === 'inbound' ? 'delivery' : 'shipment', visit.id);
  }

  /** Ручная корректировка (инвентаризация, сценарий демо «дефицит сырья»). */
  adjust(materialId: string, deltaT: number): number {
    if (!materialsRepo.getById(this.ctx.db, materialId)) throw notFound('material', materialId);
    const stockT = this.move(materialId, deltaT, 'adjust', null);
    this.checkAlerts(this.forecasts());
    return stockT;
  }

  private move(
    materialId: string,
    deltaT: number,
    reason: 'delivery' | 'shipment' | 'consumption' | 'production' | 'adjust',
    visitId: string | null,
  ): number {
    return this.ctx.uow.run(() => {
      const at = this.ctx.clock.now();
      stockMovementsRepo.insert(this.ctx.db, { materialId, at, deltaT, reason, visitId });
      const stockT = materialsRepo.adjustStock(this.ctx.db, materialId, deltaT);
      this.ctx.uow.afterCommit(() => {
        this.ctx.bus.emit('stock.changed', { materialId });
        this.ctx.bus.publish('stock', { materialId, stockT: Math.round(stockT * 10) / 10 });
      }, `stock:${materialId}`);
      return stockT;
    });
  }

  private applyProduction(dtMs: number): void {
    this.ctx.uow.run(() => {
      for (const m of materialsRepo.list(this.ctx.db)) {
        if (m.ratePerDayT <= 0) continue;
        const amount = (m.ratePerDayT * dtMs) / DAY;
        const inbound = m.direction === 'inbound';
        // Сырьё не уходит в минус: печь не может съесть то, чего нет.
        const deltaT = inbound ? -Math.min(amount, Math.max(0, m.stockT)) : amount;
        if (deltaT !== 0) this.move(m.id, deltaT, inbound ? 'consumption' : 'production', null);
      }
    });
  }

  private current(): ForecastCache {
    const now = this.ctx.clock.now();
    if (this.cache && now - this.cache.at < FORECAST_TTL_MS && now >= this.cache.at) return this.cache;
    const list = this.computeForecasts(now);
    this.cache = { at: now, list, urgency: new Map(list.map((f) => [f.materialId, f.urgency])) };
    return this.cache;
  }

  private computeForecasts(now: number): StockForecastDTO[] {
    const active = visitsRepo.listActive(this.ctx.db).filter((v) => v.weigh2At === null);
    const payload = this.payloadOf(active);
    const trucksByMaterial = new Map<string, ExpectedTruck[]>();
    for (const v of active) {
      const truck = expectedTruck(v, payload.get(v.id) ?? 0, now, this.ctx.params.slots.defaultPShow);
      if (!truck) continue;
      const list = trucksByMaterial.get(v.materialId) ?? [];
      list.push(truck);
      trucksByMaterial.set(v.materialId, list);
    }
    return materialsRepo.list(this.ctx.db).map((m) => {
      const { boundPoints: _bound, ...dto } = forecastStock(
        { materialId: m.id, material: materialOf(m), trucks: trucksByMaterial.get(m.id) ?? [], now },
        this.ctx.params.stock,
      );
      return dto;
    });
  }

  /** Сколько тонн везёт машина: по накладной, иначе по грузоподъёмности. */
  private payloadOf(visits: readonly VisitRow[]): Map<string, number> {
    const waybills = new Map(
      waybillsRepo.listByIds(this.ctx.db, visits.flatMap((v) => (v.waybillId ? [v.waybillId] : []))).map((w) => [w.id, w]),
    );
    const vehicles = new Map(vehiclesRepo.listByPlates(this.ctx.db, [...new Set(visits.map((v) => v.plate))]).map((x) => [x.plate, x]));
    return new Map(
      visits.map((v) => {
        const declaredKg = v.waybillId ? waybills.get(v.waybillId)?.declaredNetKg : undefined;
        const kg = declaredKg ?? vehicles.get(v.plate)?.maxPayloadKg ?? 0;
        return [v.id, kg / 1000];
      }),
    );
  }

  private checkAlerts(list: readonly StockForecastDTO[]): void {
    const materials = new Map(materialsRepo.list(this.ctx.db).map((m) => [m.id, m]));
    for (const f of list) {
      const m = materials.get(f.materialId);
      if (!m) continue;
      const inbound = m.direction === 'inbound';
      const type = inbound ? 'stock_low' : 'silo_full';
      const key = alertKey(type, m.id);
      const raise = inbound ? f.urgency >= this.ctx.params.stock.criticalU : f.status === 'risk' || f.status === 'critical';
      if (raise) {
        this.alerts.raise({
          type,
          severity: f.status === 'critical' ? 'critical' : 'warning',
          materialId: m.id,
          dedupeKey: key,
          params: {
            stockT: Math.round(m.stockT),
            minStockT: m.minStockT,
            capacityT: m.capacityT,
            hoursToMin: f.hoursToMin,
            hoursToFull: f.hoursToFull,
            expectedDeliveriesT: f.expectedDeliveriesT,
            urgency: f.urgency,
          },
        });
      } else if (f.urgency < ALERT_CLEAR_URGENCY) {
        this.alerts.resolveByKey(key);
      }
    }
  }
}

function materialOf(m: MaterialRow) {
  return {
    direction: m.direction,
    stockT: m.stockT,
    capacityT: m.capacityT,
    minStockT: m.minStockT,
    ratePerDayT: m.ratePerDayT,
  };
}

const WAITING_AT_PLANT: readonly VisitStatus[] = ['arrived', 'called'];

function expectedTruck(v: VisitRow, qT: number, now: number, pShow: number): ExpectedTruck | null {
  if (qT <= 0) return null;
  if (isOnSiteStatus(v.status) || WAITING_AT_PLANT.includes(v.status)) return { kind: 'on_site', qT };
  if (v.status === 'en_route' && v.etaAt !== null) {
    return { kind: 'en_route', qT, etaAt: v.etaAt, sigma: sigmaOf(v, now) };
  }
  if (v.slotStart !== null && v.slotEnd !== null && v.breakdownAt === null) {
    return { kind: 'booked', qT, slotStart: v.slotStart, slotEnd: v.slotEnd, pShow };
  }
  return null;
}

/** σ логарифма времени в пути из сохранённых медианы и P90 прогноза. */
function sigmaOf(v: VisitRow, now: number): number {
  if (v.etaAt === null || v.etaP90At === null || v.etaAt <= now || v.etaP90At <= v.etaAt) return DEFAULT_EN_ROUTE_SIGMA;
  return Math.log((v.etaP90At - now) / (v.etaAt - now)) / Z_P90;
}
