/**
 * «Виртуальный GPS» для живых визитов: телефон жюри по http:// не отдаёт геолокацию, поэтому
 * после «Выехал» машина едет по маршруту поставщика в мире симуляции и шлёт пинги от имени
 * симулятора — карта и прогноз ИИ работают как с настоящим трекером. Если за 2 минуты пришёл
 * настоящий GPS-пинг, симулятор в поездку не вмешивается.
 */
import type { VisitStatus } from '@tz/shared';
import { MINUTE } from '@tz/shared';
import { SIM_ACTOR } from '../services';
import { attempt, type SimContext } from './context';
import {
  advanceDrive,
  planDriveProfile,
  positionOf,
  startDrive,
  type DriveProfile,
  type DriveState,
} from './motion';
import { rngFor } from './random';
import type { SimRoute } from './world';

/** Сколько ждать настоящий GPS после «Выехал». */
const REAL_GPS_GRACE_MS = 2 * MINUTE;
const PING_PERIOD_MS = MINUTE;

interface VirtualTrip {
  readonly visitId: string;
  readonly departedAt: number;
  route: SimRoute | null;
  profile: DriveProfile | null;
  drive: DriveState | null;
  nextPingAt: number;
  done: boolean;
}

export class VirtualGps {
  private readonly trips = new Map<string, VirtualTrip>();

  /** Живой водитель нажал «Выехал». */
  onDepart(visitId: string, now: number): void {
    if (this.trips.has(visitId)) return;
    this.trips.set(visitId, {
      visitId,
      departedAt: now,
      route: null,
      profile: null,
      drive: null,
      nextPingAt: now + REAL_GPS_GRACE_MS,
      done: false,
    });
  }

  onStatus(visitId: string, status: VisitStatus): void {
    const trip = this.trips.get(visitId);
    if (trip && status !== 'en_route') trip.done = true;
  }

  step(now: number, ctx: SimContext): void {
    for (const trip of this.trips.values()) {
      if (!trip.done && now >= trip.nextPingAt) this.advance(trip, now, ctx);
      if (trip.done) this.trips.delete(trip.visitId);
    }
  }

  private advance(trip: VirtualTrip, now: number, ctx: SimContext): void {
    const visit = ctx.services.visits.find(trip.visitId);
    if (!visit || visit.status !== 'en_route') {
      trip.done = true;
      return;
    }
    if (!trip.drive) {
      // Настоящий GPS уже ведёт машину — не мешаем.
      const route = ctx.world.route(visit.supplierId);
      if (visit.etaSource === 'gps' || !route) {
        trip.done = true;
        return;
      }
      trip.route = route;
      // Без стоянок в пути: у машины жюри остановка на 3–8 мин посреди трассы выглядит на показе
      // как зависание, а «Приедете через» честно выросло бы на типичную стоянку (+10 мин и больше).
      const profile = planDriveProfile(route, 0, rngFor(ctx.plan.dateKey, 'virtual-gps', trip.visitId));
      trip.profile = { ...profile, stops: [] };
      trip.drive = startDrive(visit.departedAt ?? trip.departedAt);
    }
    const { route, profile, drive } = trip;
    if (!route || !profile || !drive) return;
    const step = advanceDrive(drive, route, profile, ctx.env, now);
    const pos = positionOf(route, drive);
    trip.nextPingAt = now + PING_PERIOD_MS;
    attempt(ctx, 'virtual gps ping', () =>
      ctx.services.driver.location(
        trip.visitId,
        { lat: pos.lat, lon: pos.lon, speedKmh: Math.round(drive.speedMs * 3.6), accuracyM: 10 },
        SIM_ACTOR,
      ),
    );
    if (step.arrivedAt !== null && ctx.services.visits.find(trip.visitId)?.status === 'en_route') {
      attempt(ctx, 'virtual arrival', () =>
        ctx.services.tracking.markArrived(trip.visitId, SIM_ACTOR, 'geofence', false),
      );
    }
  }
}
