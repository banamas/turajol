/**
 * Входные данные для прогноза прибытия: маршрут поставщика (полилиния + обучаемые параметры),
 * коэффициент пробок и персональная поправка водителя → EtaContext домена.
 *
 * Пробки запрашиваются у адаптера асинхронно и кешируются: обработчик GPS-пинга остаётся
 * синхронным и не ждёт внешний сервис. Без интернета пробок нет — прогноз идёт по профилю маршрута.
 */
import type { SiteDTO } from '@tz/shared';
import { MINUTE } from '@tz/shared';
import type { TrafficProvider } from '../adapters';
import { routesRepo, suppliersRepo } from '../db/repos';
import type { DriverRow, RouteRow, VisitRow } from '../db/types';
import { effectiveTrafficFactor, type EtaContext, type RouteModel, type TravelModel, travelModel } from '../domain/eta';
import { preparePolyline, type GeoPoint } from '../domain/geo';
import type { ServiceContext } from './context';
import type { SettingsService } from './settings';

/** Как часто обновлять коэффициент пробок по маршруту (виртуальное время). */
const TRAFFIC_REFRESH_MS = 3 * MINUTE;

export interface RouteEntry {
  readonly row: RouteRow;
  readonly model: RouteModel;
}

interface TrafficEntry {
  factor: number;
  at: number;
}

export class EtaModels {
  /** Ворота завода по ГИС-слою площадки: к ним сходятся маршруты, от них считается зона прибытия. */
  readonly destination: GeoPoint;
  /** Радиус зоны прибытия площадки, м. */
  readonly arrivalRadiusM: number;
  private readonly routes = new Map<string, RouteEntry>();
  /** Маршрут поставщика: справочник не меняется за день, а спрашивают его на каждом GPS-пинге. */
  private readonly supplierRoutes = new Map<string, string | null>();
  private readonly traffic = new Map<string, TrafficEntry>();
  private readonly trafficInFlight = new Set<string>();

  constructor(
    private readonly ctx: ServiceContext,
    private readonly settings: SettingsService,
    private readonly provider: TrafficProvider,
    site: SiteDTO,
  ) {
    const [lon, lat] = site.gate;
    this.destination = { lat, lon };
    this.arrivalRadiusM = site.arrivalRadiusM;
    ctx.bus.on('demo.reset', () => this.reset());
  }

  routeForSupplier(supplierId: string | null): RouteEntry | null {
    if (supplierId === null) return null;
    let routeId = this.supplierRoutes.get(supplierId);
    if (routeId === undefined) {
      routeId = suppliersRepo.getById(this.ctx.db, supplierId)?.routeId ?? null;
      this.supplierRoutes.set(supplierId, routeId);
    }
    return routeId === null ? null : this.route(routeId);
  }

  route(routeId: string): RouteEntry | null {
    const cached = this.routes.get(routeId);
    if (cached) return cached;
    const row = routesRepo.getById(this.ctx.db, routeId);
    if (!row) return null;
    const entry = { row, model: toRouteModel(row) };
    this.routes.set(routeId, entry);
    return entry;
  }

  /** Маршрут обучился после рейса — пересобрать модель при следующем обращении. */
  forgetRoute(routeId: string): void {
    this.routes.delete(routeId);
  }

  /**
   * Текущий коэффициент пробок; null — данных нет (нет интернета или источника).
   * Заодно запускает фоновое обновление, если кеш устарел.
   * Пока обновления приходят по расписанию, значение свежее и не «стареет»: иначе между
   * обновлениями оно сползало бы к 1 и прыгало назад — «Приедете через» скакало бы у едущей
   * машины то вниз, то вверх. Стареет (к 1 за trafficTtlMs) только кеш, который не обновился вовремя.
   */
  trafficFactor(routeId: string, from: GeoPoint): number | null {
    if (!this.provider.isAvailable()) return null;
    const now = this.ctx.clock.now();
    const entry = this.traffic.get(routeId);
    if (!entry || now - entry.at >= TRAFFIC_REFRESH_MS) this.refreshTraffic(routeId, from);
    if (!entry) return null;
    const overdueMs = Math.max(0, now - entry.at - TRAFFIC_REFRESH_MS);
    return effectiveTrafficFactor(entry.factor, overdueMs, this.ctx.params.eta);
  }

  context(visit: Pick<VisitRow, 'supplierId' | 'slotEnd'>, driver: DriverRow | null, from?: GeoPoint): EtaContext {
    const settings = this.settings.get();
    const route = this.routeForSupplier(visit.supplierId);
    const origin = from ?? firstPoint(route) ?? this.destination;
    return {
      utcOffsetMin: settings.utcOffsetMin,
      route: route?.model ?? null,
      destination: this.destination,
      arrivalRadiusM: this.arrivalRadiusM,
      slotEnd: visit.slotEnd,
      graceMin: settings.graceMin,
      driverBias: { bias: driver?.etaBias ?? 0, n: driver?.etaBiasN ?? 0 },
      trafficFactor: route ? this.trafficFactor(route.row.id, origin) : null,
    };
  }

  /** Время в пути при выезде сейчас: по маршруту поставщика или по прямой от точки. */
  travel(supplierId: string | null, departAt: number, origin: GeoPoint | null, driver: DriverRow | null): TravelModel | null {
    const ctx = this.context({ supplierId, slotEnd: null }, driver, origin ?? undefined);
    return travelModel(departAt, { origin }, ctx, this.ctx.params.eta);
  }

  private refreshTraffic(routeId: string, from: GeoPoint): void {
    if (this.trafficInFlight.has(routeId)) return;
    this.trafficInFlight.add(routeId);
    this.provider
      .getFactor({ routeId, from, to: this.destination })
      .then((estimate) => {
        if (estimate) this.traffic.set(routeId, { factor: estimate.factor, at: this.ctx.clock.now() });
      })
      .catch((err: unknown) => this.ctx.log.warn({ err, routeId }, 'traffic refresh failed'))
      .finally(() => this.trafficInFlight.delete(routeId));
  }

  private reset(): void {
    this.routes.clear();
    this.supplierRoutes.clear();
    this.traffic.clear();
  }
}

function toRouteModel(row: RouteRow): RouteModel {
  return {
    line: preparePolyline(row.polyline),
    speedProfileKmh: row.speedProfile,
    kappa2: row.kappa2,
    stopRateMinPerKm: row.stopRateMinPerKm,
  };
}

function firstPoint(route: RouteEntry | null): GeoPoint | null {
  const first = route?.row.polyline[0];
  return first ? { lat: first[0], lon: first[1] } : null;
}
