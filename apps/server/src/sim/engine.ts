/**
 * Движок симулятора: машины дня (TruckAgent), площадка завода (SiteFloor), виртуальный GPS
 * живых визитов и машины без записи. Узнаёт о мире только из событий сервисов (visit.changed,
 * weighing.captured, plate_read, notification) и действует их публичными методами.
 *
 * Один и тот же движок работает в живом демо (ticker, симуляторы адаптеров) и на прогреве
 * дня / в тестах (FixedClock, мгновенное железо). Состояние агентов не держит ссылок на сервисы,
 * поэтому прогретый день передаётся живому движку целиком (snapshot → new SimEngine).
 */
import type { DriverNotificationDTO, ServerEvent } from '@tz/shared';
import type { EventBus } from '../core/event-bus';
import type { DomainEventMap } from '../core/event-bus';
import type { Services } from '../services';
import type { Logger } from '../services/context';
import { cargoFromVehicle, type CargoPlan } from './cargo';
import { LIVE_PING_BUDGET, PingBudget, SimStats, type SimContext } from './context';
import { LIVE_BOOKING_HEADROOM, type DayPlan } from './day-plan';
import { DemoFaults } from './faults';
import type { SimHardware } from './hardware';
import type { DriveEnv } from './motion';
import { rngFor } from './random';
import { SiteFloor } from './site';
import { SpareYard } from './spare-yard';
import { lacksLiveHeadroom, TruckAgent } from './truck-agent';
import { VirtualGps } from './virtual-gps';
import { WaybillDesk } from './waybill-desk';
import type { SimWorld } from './world';

/** Тара и грузоподъёмность живой машины, которой нет в справочнике (как в DriverService). */
const GENERIC_VEHICLE = { tareKg: 15_000, maxPayloadKg: 25_000 };
/** Как часто проверять запас живой записи по окнам дня. */
const HEADROOM_CHECK_MS = 2 * 60_000;

export interface SimPorts {
  readonly services: Services;
  readonly bus: EventBus;
  readonly hardware: SimHardware;
  readonly log: Logger;
  /** GPS-пингов за шаг (по умолчанию — для живого тика). */
  readonly pingBudget?: number;
}

/** Состояние дня, которое переходит от прогрева к живому движку. */
export interface EngineState {
  readonly trucks: readonly TruckAgent[];
  readonly floor: SiteFloor;
  readonly gps: VirtualGps;
  readonly desk: WaybillDesk;
  readonly yard: SpareYard;
  readonly stats: SimStats;
  readonly walkInsDispatched: number;
  readonly scenarioRuns: number;
}

export class SimEngine {
  readonly ctx: SimContext;
  readonly trucks: readonly TruckAgent[];
  readonly floor: SiteFloor;
  readonly yard: SpareYard;
  private readonly gps: VirtualGps;
  private readonly desk: WaybillDesk;
  private readonly owners = new Map<string, TruckAgent>();
  private readonly unsubscribes: (() => void)[] = [];
  private walkInsDispatched: number;
  private scenarioRuns: number;
  private lastStepAt: number | null = null;
  /** Следующая проверка запаса живой записи (см. keepLiveHeadroom). */
  private nextHeadroomCheckAt = 0;

  constructor(
    private readonly ports: SimPorts,
    readonly world: SimWorld,
    readonly plan: DayPlan,
    initial: EngineState | null = null,
  ) {
    this.trucks = initial?.trucks ?? createTrucks(world, plan);
    this.floor = initial?.floor ?? new SiteFloor();
    this.gps = initial?.gps ?? new VirtualGps();
    this.desk = initial?.desk ?? new WaybillDesk(plan.dateKey);
    this.yard = initial?.yard ?? new SpareYard(plan.spares, plan.dateKey);
    this.walkInsDispatched = initial?.walkInsDispatched ?? 0;
    this.scenarioRuns = initial?.scenarioRuns ?? 0;
    const env: DriveEnv = {
      utcOffsetMin: ports.services.settings.get().utcOffsetMin,
      trafficFactor: (routeId, at) => ports.hardware.trafficFactor(routeId, at),
    };
    this.ctx = {
      services: ports.services,
      hardware: ports.hardware,
      world,
      plan,
      desk: this.desk,
      env,
      log: ports.log,
      pings: new PingBudget(ports.pingBudget ?? LIVE_PING_BUDGET),
      stats: initial?.stats ?? new SimStats(),
      faults: new DemoFaults(),
      cargoOf: (visitId) => this.cargoOf(visitId),
    };
    this.subscribe();
  }

  get stats(): SimStats {
    return this.ctx.stats;
  }

  /** Один шаг мира до момента now: машины в пути, площадка, машины без записи. */
  step(now: number): void {
    if (this.lastStepAt !== null && now < this.lastStepAt) {
      this.ports.log.warn({ now, last: this.lastStepAt }, 'simulator clock went backwards');
    }
    this.lastStepAt = now;
    this.ctx.pings.refill();
    for (const truck of this.trucks) {
      this.guarded(`truck ${truck.truck.plate}`, () => truck.step(now, this.ctx));
      const visitId = truck.visitId;
      if (visitId !== null) this.owners.set(visitId, truck);
    }
    this.guarded('live booking headroom', () => this.keepLiveHeadroom(now));
    this.guarded('planned walk-ins', () => this.dispatchPlannedWalkIns(now));
    this.guarded('virtual gps', () => this.gps.step(now, this.ctx));
    this.guarded('demo faults', () => this.ctx.faults.step(now, this.ctx));
    this.guarded('site floor', () => this.floor.step(now, this.ctx));
  }

  /**
   * Запас живой записи: в окнах от «сейчас + 30 мин» жюри с телефона всегда находит хотя бы два места.
   * Водители симулятора сами его не занимают (TruckAgent.pickSlot), но ИИ переносит опаздывающих
   * в окна позже — тогда ещё не выехавший водитель из того окна выбирает себе окно попозже.
   */
  private keepLiveHeadroom(now: number): void {
    if (now < this.nextHeadroomCheckAt) return;
    this.nextHeadroomCheckAt = now + HEADROOM_CHECK_MS;
    const day = this.ctx.services.booking.dayOverview(now);
    for (const slot of day) {
      if (!lacksLiveHeadroom(slot, now)) continue;
      let free = slot.capacity - slot.booked;
      for (const truck of this.trucks) {
        if (free >= LIVE_BOOKING_HEADROOM) break;
        if (truck.yieldWindow(slot.start, now, this.ctx)) free += 1;
      }
    }
  }

  /** Отдать состояние дня (прогрев → живое демо). Движок после этого не используется. */
  snapshot(): EngineState {
    return {
      trucks: this.trucks,
      floor: this.floor,
      gps: this.gps,
      desk: this.desk,
      yard: this.yard,
      stats: this.ctx.stats,
      walkInsDispatched: this.walkInsDispatched,
      scenarioRuns: this.scenarioRuns,
    };
  }

  /** Номер следующего запуска сценария — от него зависит, какую машину выберет сценарий. */
  nextScenarioRun(): number {
    this.scenarioRuns += 1;
    this.ctx.stats.scenarioRuns += 1;
    return this.scenarioRuns;
  }

  agentOfVisit(visitId: string): TruckAgent | null {
    const known = this.owners.get(visitId);
    if (known && known.visitId === visitId) return known;
    const found = this.trucks.find((t) => t.visitId === visitId) ?? null;
    if (found) this.owners.set(visitId, found);
    return found;
  }

  dispose(): void {
    for (const off of this.unsubscribes.splice(0)) off();
    // Неисправности демо не переживают движок: новый день начинается с исправным железом.
    this.guarded('clear demo faults', () => this.ctx.faults.clear(this.ports.hardware));
  }

  // ───────────────────────────── События сервисов ─────────────────────────────

  private subscribe(): void {
    const { bus } = this.ports;
    this.unsubscribes.push(
      bus.on('visit.changed', (e) => this.onVisitChanged(e)),
      bus.on('weighing.captured', (e) => this.floor.onWeighingCaptured(e.visitId)),
      bus.subscribeClient((event) => this.onClientEvent(event)),
    );
  }

  private onVisitChanged(e: DomainEventMap['visit.changed']): void {
    const now = this.ports.services.ctx.clock.now();
    this.agentOfVisit(e.visitId)?.onVisitStatus(e.visitId, e.status, now);
    this.floor.onVisitChanged(
      e.visitId,
      e.status,
      e.cause,
      () => this.isSimulated(e.visitId),
      () => rngFor(this.plan.dateKey, 'site', e.visitId),
    );
    if (e.status === 'en_route' && e.cause === 'depart' && !this.isSimulated(e.visitId)) {
      this.gps.onDepart(e.visitId, now);
    } else {
      this.gps.onStatus(e.visitId, e.status);
    }
  }

  private onClientEvent(event: ServerEvent): void {
    if (event.type === 'plate_read') this.floor.onPlateRead(event.data);
    else if (event.type === 'notification') this.onNotification(event.data);
  }

  private onNotification(n: DriverNotificationDTO): void {
    if (n.visitId === null) return;
    this.agentOfVisit(n.visitId)?.onNotification(n, this.ports.services.ctx.clock.now());
  }

  // ───────────────────────────── Внутреннее ─────────────────────────────

  /** Визит симулируемого водителя (парк демо), а не живой с телефона жюри. */
  private isSimulated(visitId: string): boolean {
    if (this.agentOfVisit(visitId)) return true;
    return this.ports.services.visits.find(visitId)?.simulated === true;
  }

  private cargoOf(visitId: string): CargoPlan {
    const run = this.agentOfVisit(visitId)?.run;
    if (run && run.visitId === visitId) return run.cargo;
    const visit = this.ports.services.visits.dto(visitId);
    const spare = this.yard.cargoOf(visit.plate);
    if (spare && visit.simulated) return spare;
    const vehicle = this.ports.services.driver.vehicles(visit.driverId).find((v) => v.plate === visit.plate);
    // Случайность — по визиту: первое и второе взвешивание видят один и тот же груз.
    const rng = rngFor(this.plan.dateKey, 'live-cargo', visitId);
    return cargoFromVehicle(visit.direction, vehicle ?? GENERIC_VEHICLE, visit.declaredNetKg, rng);
  }

  /** Редкие машины без записи обычного дня — из резерва парка, если машина свободна. */
  private dispatchPlannedWalkIns(now: number): void {
    const due = this.plan.walkIns.slice(this.walkInsDispatched).filter((w) => w.at <= now);
    for (const walkIn of due) {
      this.walkInsDispatched += 1;
      const truck = this.yard.available(this.ctx, this.floor).find((t) => t.plate === walkIn.plate);
      if (truck) this.yard.dispatch(truck, this.ctx, this.floor, { guardPatienceMs: null, quality: 'good' });
    }
  }

  /** Ошибка одного агента не останавливает мир — в журнал и дальше. */
  private guarded(what: string, fn: () => void): void {
    try {
      fn();
    } catch (err) {
      this.ctx.stats.unexpectedErrors += 1;
      this.ports.log.error({ err, what }, 'simulator step failed');
    }
  }
}

function createTrucks(world: SimWorld, plan: DayPlan): TruckAgent[] {
  return world.trucks
    .filter((t) => plan.tripsByPlate.has(t.plate))
    .map(
      (t) =>
        new TruckAgent(
          t,
          plan.tripsByPlate.get(t.plate) ?? [],
          plan.firstBookingAt.get(t.plate) ?? null,
          plan.dateKey,
        ),
    );
}
