/**
 * Запись на окна: окна дня с живой загрузкой и рекомендацией ИИ (domain/slots), запись машины
 * с проверками, перенос самим водителем и диспетчером, привязка накладной.
 */
import type { Channel, SlotDTO } from '@tz/shared';
import { DAY, isPreGateStatus, isValidPlate, normalizePlate, parseLocalDate, startOfLocalDay } from '@tz/shared';
import { AppError, notFound } from '../core/errors';
import { newId, visitNumber } from '../core/ids';
import { driversRepo, materialsRepo, suppliersRepo, vehiclesRepo, visitsRepo, waybillsRepo } from '../db/repos';
import type { DriverRow, MaterialRow, SupplierRow, VisitRow, WaybillRow } from '../db/types';
import { etaFromSchedule, initialEtaState, updateEtaFromPing, type TravelModel } from '../domain/eta';
import type { GeoPoint } from '../domain/geo';
import { bookableCapacity, buildSlotGrid, recommendSlots, slotCapacity, type SlotWindow } from '../domain/slots';
import { decisionBy, type Actor, type ServiceContext } from './context';
import type { DecisionLog } from './decisions';
import { etaFields } from './eta-fields';
import type { EtaModels } from './eta-models';
import type { NotificationService } from './notifications';
import type { SettingsService } from './settings';
import type { StockService } from './stock';
import type { VisitFields, VisitStore } from './visit-store';

export interface SlotsQuery {
  date: string;
  materialId: string;
  supplierId?: string;
  lat?: number;
  lon?: number;
}

export interface BookInput {
  plate: string;
  materialId: string;
  supplierId: string | null;
  waybillId: string | null;
  slotStart: number;
}

/** Статусы, которые не занимают место в окне. */
const FREES_SLOT = new Set(['cancelled', 'no_show']);
/** Ожидаемых машин без записи на окно — доля резерва: часть резерва обычно приезжает (оценка до пилота). */
const EXPECTED_WALK_IN_SHARE = 0.5;

export class BookingService {
  constructor(
    private readonly ctx: ServiceContext,
    private readonly settings: SettingsService,
    private readonly visits: VisitStore,
    private readonly stock: StockService,
    private readonly eta: EtaModels,
    private readonly notifications: NotificationService,
    private readonly decisions: DecisionLog,
  ) {}

  // ───────────────────────────── Окна ─────────────────────────────

  slots(query: SlotsQuery, driverId: string | null): { slots: SlotDTO[]; etaAt: number | null } {
    const material = this.requireMaterial(query.materialId);
    const supplierId = query.supplierId ?? null;
    if (supplierId !== null) this.requireSupplier(supplierId, material);
    const settings = this.settings.get();
    const now = this.ctx.clock.now();
    const dayStart = parseLocalDate(query.date, settings.utcOffsetMin);
    const driver = driverId ? driversRepo.getById(this.ctx.db, driverId) : null;
    const origin = query.lat !== undefined && query.lon !== undefined ? { lat: query.lat, lon: query.lon } : null;
    const travel = this.travelFor(supplierId, origin, driver, now);
    const result = this.recommend(dayStart, travel, this.stock.urgency(material.id), 'reachable');
    // Рекомендованные идут первыми (лучший — выбран по умолчанию), затем остальные по времени.
    const recommended = new Set(result.recommended.map((s) => s.start));
    const slots = [...result.recommended, ...result.slots.filter((s) => !recommended.has(s.start))];
    return { slots, etaAt: travel ? Math.round(now + travel.medianS * 1000) : null };
  }

  /** Окна дня целиком (с прошедшими) — для дашборда диспетчера. */
  dayOverview(now: number): SlotDTO[] {
    const dayStart = startOfLocalDay(now, this.settings.get().utcOffsetMin);
    return this.recommend(dayStart, null, 0, 'all').slots;
  }

  /** Окно, в которое попадает момент (или null вне рабочего дня). */
  windowAt(ms: number): SlotWindow | null {
    return this.grid(ms).find((w) => w.start <= ms && ms < w.end) ?? null;
  }

  // ───────────────────────────── Запись ─────────────────────────────

  book(driverId: string, input: BookInput, actor: Actor, channel: Channel = 'app'): VisitRow {
    const driver = driversRepo.getById(this.ctx.db, driverId);
    if (!driver) throw notFound('driver', driverId);
    const plate = requirePlate(input.plate);
    const vehicle = vehiclesRepo.get(this.ctx.db, plate);
    if (!vehicle) throw new AppError('validation', 'Vehicle is not registered, add it first', { plate });
    if (vehicle.driverId !== driverId && actor.kind === 'driver') {
      throw new AppError('forbidden', 'Vehicle belongs to another driver', { plate });
    }
    const material = this.requireMaterial(input.materialId);
    const staffBooking = actor.kind === 'staff';
    return this.ctx.uow.run(() => {
      this.assertNoActiveVisit(plate);
      const window = this.requireBookableWindow(input.slotStart, null, staffBooking);
      const waybill = input.waybillId ? this.requireWaybill(input.waybillId, plate, material.id) : null;
      const supplier = this.resolveSupplier(input.supplierId ?? waybill?.supplierId ?? null, material);
      const visit = this.visits.create(
        {
          id: newId('vis'),
          status: 'booked',
          direction: material.direction,
          channel,
          simulated: driver.simulated,
          plate,
          vehicleType: vehicle.type,
          driverId,
          materialId: material.id,
          supplierId: supplier.id,
          waybillId: null,
          slotStart: window.start,
          slotEnd: window.end,
          originalSlotStart: window.start,
          bookedAt: this.ctx.clock.now(),
          ...this.scheduleEta(window, supplier.id, driver),
        },
        { actor, cause: 'book', data: { channel, slotStart: window.start } },
      );
      const linked = this.linkWaybill(visit, waybill, driverId, actor);
      this.notifications.notify(driverId, visit.id, 'booked', {
        number: visitNumber(linked.seq),
        slotStart: window.start,
        slotEnd: window.end,
        passCode: linked.passCode,
      });
      return linked;
    });
  }

  /** Водитель сам выбрал другое окно (вместо предложенного ИИ) — сохраняет контроль. */
  reschedule(visitId: string, slotStart: number, actor: Actor): VisitRow {
    return this.ctx.uow.run(() => {
      const visit = this.visits.get(visitId);
      if (visit.status !== 'booked' && visit.status !== 'en_route' && visit.status !== 'arrived') {
        throw new AppError('invalid_transition', 'Window can be changed only before the gate', { status: visit.status });
      }
      const window = this.requireBookableWindow(slotStart, visit, false);
      return this.visits.update(
        visitId,
        {
          slotStart: window.start,
          slotEnd: window.end,
          standby: false,
          // Опоздание относилось к старому окну; новое водитель выбрал с его учётом.
          delayReportedMin: null,
          etaState: visit.etaState ? { ...visit.etaState, lateStreak: 0 } : null,
        },
        { actor, cause: 'reschedule', data: { from: visit.slotStart, to: window.start } },
        'rescheduled',
      );
    });
  }

  /** Диспетчер переносит окно вручную — решение журналируется и объясняется водителю. */
  move(visitId: string, slotStart: number, actor: Actor): VisitRow {
    return this.ctx.uow.run(() => {
      const visit = this.visits.get(visitId);
      if (!isPreGateStatus(visit.status)) {
        throw new AppError('invalid_transition', 'Only visits before the gate can be moved', { status: visit.status });
      }
      const window = this.requireBookableWindow(slotStart, visit, true);
      const later = visit.slotStart === null || window.start > visit.slotStart;
      const decision = this.decisions.record({
        kind: later ? 'move_later' : 'offer_earlier',
        status: 'applied',
        visitId,
        fromSlotStart: visit.slotStart,
        toSlotStart: window.start,
        reason: 'manual',
        params: {},
        by: decisionBy(actor),
      });
      const moved = this.visits.update(
        visitId,
        { slotStart: window.start, slotEnd: window.end, standby: false, delayReportedMin: null },
        { actor, cause: 'dispatcher.move', data: { from: visit.slotStart, to: window.start, decisionId: decision.id } },
        'moved',
      );
      if (later) {
        this.notifications.notify(visit.driverId, visitId, 'moved_later', {
          decisionId: decision.id,
          fromSlotStart: visit.slotStart,
          toSlotStart: window.start,
          reason: 'manual',
          etaAt: visit.etaAt,
          pLate: visit.etaPLate,
          earlyReport: visit.earlyReport,
        });
      } else {
        this.notifications.notify(visit.driverId, visitId, 'booked', {
          number: visitNumber(moved.seq),
          slotStart: window.start,
          slotEnd: window.end,
          passCode: moved.passCode,
        });
      }
      return moved;
    });
  }

  /**
   * Окно на сетке дня, не прошедшее и со свободным местом.
   * own — визит, который переносится: его собственное место не считается занятым.
   * reserve — можно занять резерв (диспетчер, приоритетные случаи).
   */
  requireBookableWindow(slotStart: number, own: VisitRow | null, reserve: boolean): SlotWindow {
    const window = this.grid(slotStart).find((w) => w.start === slotStart);
    if (!window) throw new AppError('validation', 'Not a window start within the workday', { slotStart });
    const now = this.ctx.clock.now();
    if (window.end <= now) throw new AppError('validation', 'Window is in the past', { slotStart });
    const cap = slotCapacity(this.settings.get(), this.ctx.params.slots);
    const limit = reserve ? cap.total : bookableCapacity(cap, window.start, now, this.ctx.params.slots);
    const used = this.usage(window.start, window.end, own?.id ?? null);
    if (used >= limit) throw new AppError('slot_full', 'No free places in this window', { slotStart, used, limit });
    return window;
  }

  // ───────────────────────────── Внутреннее ─────────────────────────────

  private recommend(
    dayStart: number,
    travel: TravelModel | null,
    urgency: number,
    visibility: 'reachable' | 'all',
  ) {
    const settings = this.settings.get();
    const now = this.ctx.clock.now();
    const booked = new Map<number, number>();
    for (const v of visitsRepo.listForSlotRange(this.ctx.db, dayStart, dayStart + DAY + DAY)) {
      if (v.slotStart !== null && !FREES_SLOT.has(v.status)) booked.set(v.slotStart, (booked.get(v.slotStart) ?? 0) + 1);
    }
    const cap = slotCapacity(settings, this.ctx.params.slots);
    return recommendSlots(
      {
        now,
        dayStart,
        settings,
        bookedBySlot: booked,
        currentQueue: this.currentQueue(),
        travel,
        materialUrgency: urgency,
        expectedWalkInsPerSlot: cap.reserve * EXPECTED_WALK_IN_SHARE,
        visibility,
      },
      this.ctx.params.slots,
    );
  }

  /** Время в пути: от точки (по маршруту поставщика, если она на нём) или от начала маршрута. */
  private travelFor(
    supplierId: string | null,
    origin: GeoPoint | null,
    driver: DriverRow | null,
    now: number,
  ): TravelModel | null {
    const route = this.eta.routeForSupplier(supplierId);
    if (origin && route) {
      const ctx = this.eta.context({ supplierId, slotEnd: null }, driver, origin);
      const update = updateEtaFromPing(initialEtaState(), { at: now, ...origin }, ctx, this.ctx.params.eta);
      if (update) return { medianS: Math.max(60, (update.estimate.at - now) / 1000), sigma: update.estimate.sigma };
    }
    return this.eta.travel(supplierId, now, origin, driver);
  }

  private scheduleEta(window: SlotWindow, supplierId: string, driver: DriverRow): VisitFields {
    const ctx = this.eta.context({ supplierId, slotEnd: window.end }, driver);
    const estimate = etaFromSchedule(window.start, this.ctx.clock.now(), {}, ctx, this.ctx.params.eta);
    return etaFields(estimate);
  }

  private grid(ms: number): SlotWindow[] {
    const settings = this.settings.get();
    return buildSlotGrid(startOfLocalDay(ms, settings.utcOffsetMin), settings);
  }

  private usage(start: number, end: number, excludeVisitId: string | null): number {
    return visitsRepo
      .listForSlotRange(this.ctx.db, start, end)
      .filter((v) => v.slotStart === start && !FREES_SLOT.has(v.status) && v.id !== excludeVisitId).length;
  }

  private currentQueue(): number {
    return visitsRepo
      .listActive(this.ctx.db)
      .filter((v) => v.status === 'arrived' || v.status === 'called' || v.status === 'at_gate').length;
  }

  private assertNoActiveVisit(plate: string): void {
    const active = visitsRepo.findActiveByPlate(this.ctx.db, plate);
    if (active) {
      throw new AppError('conflict', 'This truck already has an active booking', { visitId: active.id, plate });
    }
  }

  private requireMaterial(id: string): MaterialRow {
    const m = materialsRepo.getById(this.ctx.db, id);
    if (!m) throw new AppError('validation', `Unknown material ${id}`);
    return m;
  }

  private requireSupplier(id: string, material: MaterialRow): SupplierRow {
    const s = suppliersRepo.getById(this.ctx.db, id);
    if (!s) throw new AppError('validation', `Unknown supplier ${id}`);
    if (!s.materialIds.includes(material.id)) {
      throw new AppError('validation', 'Supplier does not handle this material', { supplierId: id, materialId: material.id });
    }
    return s;
  }

  /** Поставщик указан — проверяем; не указан — первый, кто работает с материалом (для накладной). */
  private resolveSupplier(id: string | null, material: MaterialRow): SupplierRow {
    if (id !== null) return this.requireSupplier(id, material);
    const kind = material.direction === 'inbound' ? 'supplier' : 'customer';
    const s = suppliersRepo.list(this.ctx.db).find((x) => x.kind === kind && x.materialIds.includes(material.id));
    if (!s) throw new AppError('validation', 'No counterparty for this material', { materialId: material.id });
    return s;
  }

  private requireWaybill(id: string, plate: string, materialId: string): WaybillRow {
    const w = waybillsRepo.getById(this.ctx.db, id);
    if (!w) throw new AppError('validation', `Unknown waybill ${id}`);
    if (normalizePlate(w.plate) !== plate || w.materialId !== materialId) {
      throw new AppError('validation', 'Waybill is for another truck or material', { waybillId: id });
    }
    if (w.status !== 'issued' && w.status !== 'in_transit') {
      throw new AppError('conflict', 'Waybill is already closed', { waybillId: id, status: w.status });
    }
    return w;
  }

  /**
   * Накладная рейса: выбранная водителем, иначе открытая э-ТТН/СНТ на эту машину. Нет ни той, ни
   * другой — рейс без накладной (waybillId = null): заявленного веса нет, сверки «по накладной» и
   * вердикта тоже. Заготовку с весом по грузоподъёмности не заводим: это выдуманная цифра, которую
   * водитель увидел бы в квитанции как «по накладной», а отмена записи вернула бы её в «открытые».
   */
  private linkWaybill(visit: VisitRow, chosen: WaybillRow | null, driverId: string, actor: Actor): VisitRow {
    const open = chosen ?? waybillsRepo.findOpenByPlate(this.ctx.db, visit.plate);
    const reusable = open && open.materialId === visit.materialId && (open.visitId === null || open.visitId === visit.id);
    if (!reusable) return visit;
    const waybill = waybillsRepo.update(this.ctx.db, open.id, { visitId: visit.id, driverId, status: 'in_transit' });
    return this.visits.update(
      visit.id,
      { waybillId: waybill.id, supplierId: waybill.supplierId },
      { actor, cause: 'waybill.link', data: { waybillId: waybill.id, kind: waybill.kind } },
      null,
    );
  }
}

export function requirePlate(input: string): string {
  const plate = normalizePlate(input);
  if (!isValidPlate(plate)) throw new AppError('invalid_plate', 'Not a valid Kazakhstan plate', { plate: input });
  return plate;
}
