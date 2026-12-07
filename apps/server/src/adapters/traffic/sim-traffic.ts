/**
 * Симулятор пробок: суточный профиль по маршрутам плюс инциденты демо-сценариев
 * («авария на трассе — +60 % времени до 10:30»). Без интернета данных о пробках нет —
 * как и у настоящего провайдера, — и ETA считается по истории маршрута.
 */
import type { Clock } from '../../core/clock';
import type { Connectivity, TrafficEstimate, TrafficProvider, TrafficQuery } from '../types';
import { clampTrafficFactor, routeCongestion } from './congestion-profile';

export interface TrafficIncident {
  id: string;
  routeId: string;
  /** Во сколько раз дольше ехать, пока действует инцидент. */
  factor: number;
  /** До какого момента (время системы). */
  untilMs: number;
}

export interface SimTrafficOptions {
  clock: Clock;
  connectivity: Connectivity;
  /** Смещение пояса завода от UTC, мин (Казахстан — единый UTC+5). */
  utcOffsetMin: number;
}

export class SimTrafficProvider implements TrafficProvider {
  readonly kind = 'sim';
  private incidents: TrafficIncident[] = [];
  private incidentCounter = 0;

  constructor(private readonly options: SimTrafficOptions) {}

  isAvailable(): boolean {
    return this.options.connectivity.isOnline();
  }

  getFactor(query: TrafficQuery): Promise<TrafficEstimate | null> {
    if (!this.isAvailable()) return Promise.resolve(null);
    const at = this.options.clock.now();
    return Promise.resolve({
      routeId: query.routeId,
      factor: this.factorAt(query.routeId, at),
      at,
      source: 'sim',
      liveSec: null,
      freeFlowSec: null,
    });
  }

  /**
   * «Реальные» пробки мира симуляции — не зависят от нашего интернета. Симулятор двигает
   * машины с этим коэффициентом, а ИИ видит его, только пока интернет есть.
   */
  factorAt(routeId: string, atMs: number): number {
    let factor = routeCongestion(routeId, atMs, this.options.utcOffsetMin);
    for (const incident of this.incidents) {
      if (incident.routeId === routeId && incident.untilMs > atMs) factor *= incident.factor;
    }
    return clampTrafficFactor(factor);
  }

  addIncident(routeId: string, factor: number, untilMs: number): TrafficIncident {
    this.pruneExpired();
    this.incidentCounter++;
    const incident: TrafficIncident = { id: `inc_${this.incidentCounter}`, routeId, factor, untilMs };
    this.incidents.push(incident);
    return incident;
  }

  activeIncidents(): readonly TrafficIncident[] {
    this.pruneExpired();
    return this.incidents;
  }

  /** Сброс демо. */
  clearIncidents(): void {
    this.incidents = [];
  }

  private pruneExpired(): void {
    const now = this.options.clock.now();
    this.incidents = this.incidents.filter((i) => i.untilMs > now);
  }
}
