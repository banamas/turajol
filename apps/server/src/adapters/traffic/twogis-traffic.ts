/**
 * Пробки из 2GIS Routing API (есть маршрутизация грузовиков по Казахстану).
 *
 * factor = clamp(T_live / T_freeflow, 0.8, 2.0):
 *  - T_live — маршрут с текущими пробками (traffic_mode: "jam");
 *  - T_freeflow — тот же маршрут по статистике на ближайшие 03:00 по заводу
 *    (traffic_mode: "statistics" + utc) — ночью дороги практически свободны. Меняется редко,
 *    поэтому кэшируется на сутки.
 * Живой коэффициент кэшируется на 10 минут по routeId: это свойство маршрута, а не машины,
 * и так мы укладываемся в лимиты ключа. Одновременные запросы по маршруту объединяются.
 *
 * Допущения об API (проверять при подключении ключа; любое расхождение даёт null, а не сбой):
 *  - POST {baseUrl}?key=… с JSON { points:[{type:"stop",lon,lat}×2], transport, route_mode,
 *    traffic_mode, utc? };
 *  - ответ { status?: "OK", result: [{ total_duration: <секунды>, total_distance: <метры> }, …] };
 *  - демо-ключ ограничен маршрутами до 50 км — для длинных маршрутов ответ будет ошибкой → null.
 * После ошибки 60 с не дёргаем API (неверный ключ не должен превращаться в шторм запросов).
 */
import { DAY, HOUR, startOfLocalDay } from '@tz/shared';
import type { Clock } from '../../core/clock';
import { AdapterError } from '../errors';
import type { AdapterLogger, Connectivity, GeoPoint, TrafficEstimate, TrafficProvider, TrafficQuery } from '../types';
import { isRecord, readBodyText, parseJsonSafely, type FetchFn } from '../util/http';
import { clampTrafficFactor } from './congestion-profile';

const ADAPTER = 'traffic:2gis';
const DEFAULT_BASE_URL = 'https://routing.api.2gis.com/routing/7.0.0/global';
const FREE_FLOW_LOCAL_HOUR = 3;
const FAILURE_COOLDOWN_MS = 60_000;

export interface TwoGisOptions {
  apiKey: string;
  clock: Clock;
  connectivity: Connectivity;
  log: AdapterLogger;
  utcOffsetMin: number;
  baseUrl?: string;
  transport?: 'truck' | 'car';
  cacheTtlMs?: number;
  freeFlowTtlMs?: number;
  timeoutMs?: number;
  fetchFn?: FetchFn;
  /** Реальное время: кэш и паузы — про лимиты настоящего API, а не про виртуальный день. */
  realNow?: () => number;
}

interface Cached<T> {
  value: T;
  expiresAt: number;
}

type TrafficMode = 'jam' | 'statistics';

export class TwoGisTrafficProvider implements TrafficProvider {
  readonly kind = '2gis';
  private readonly live = new Map<string, Cached<TrafficEstimate>>();
  private readonly freeFlow = new Map<string, Cached<number>>();
  private readonly inFlight = new Map<string, Promise<TrafficEstimate | null>>();
  private lastFailureAt: number | null = null;
  private readonly fetchFn: FetchFn;
  private readonly realNow: () => number;
  private readonly baseUrl: string;
  private readonly cacheTtlMs: number;
  private readonly freeFlowTtlMs: number;
  private readonly timeoutMs: number;

  constructor(private readonly options: TwoGisOptions) {
    this.fetchFn = options.fetchFn ?? fetch;
    this.realNow = options.realNow ?? Date.now;
    this.baseUrl = options.baseUrl ?? DEFAULT_BASE_URL;
    this.cacheTtlMs = options.cacheTtlMs ?? 10 * 60_000;
    this.freeFlowTtlMs = options.freeFlowTtlMs ?? DAY;
    this.timeoutMs = options.timeoutMs ?? 8_000;
  }

  isAvailable(): boolean {
    return this.options.apiKey !== '' && this.options.connectivity.isOnline() && !this.inCooldown();
  }

  getFactor(query: TrafficQuery): Promise<TrafficEstimate | null> {
    if (!this.isAvailable()) return Promise.resolve(null);
    const cached = this.live.get(query.routeId);
    if (cached && cached.expiresAt > this.realNow()) return Promise.resolve(cached.value);
    const running = this.inFlight.get(query.routeId);
    if (running) return running;
    const request = this.fetchEstimate(query).finally(() => this.inFlight.delete(query.routeId));
    this.inFlight.set(query.routeId, request);
    return request;
  }

  private async fetchEstimate(query: TrafficQuery): Promise<TrafficEstimate | null> {
    try {
      const [liveSec, freeFlowSec] = await Promise.all([
        this.routeDurationSec(query.from, query.to, 'jam'),
        this.freeFlowSec(query),
      ]);
      const estimate: TrafficEstimate = {
        routeId: query.routeId,
        factor: clampTrafficFactor(liveSec / freeFlowSec),
        at: this.options.clock.now(),
        source: '2gis',
        liveSec,
        freeFlowSec,
      };
      this.live.set(query.routeId, { value: estimate, expiresAt: this.realNow() + this.cacheTtlMs });
      this.lastFailureAt = null;
      return estimate;
    } catch (err) {
      this.lastFailureAt = this.realNow();
      this.options.log.warn({ err, routeId: query.routeId }, '2GIS traffic unavailable, ETA uses no-traffic model');
      return null;
    }
  }

  private async freeFlowSec(query: TrafficQuery): Promise<number> {
    const cached = this.freeFlow.get(query.routeId);
    if (cached && cached.expiresAt > this.realNow()) return cached.value;
    const seconds = await this.routeDurationSec(query.from, query.to, 'statistics', this.nextFreeFlowUtcSec());
    this.freeFlow.set(query.routeId, { value: seconds, expiresAt: this.realNow() + this.freeFlowTtlMs });
    return seconds;
  }

  private async routeDurationSec(from: GeoPoint, to: GeoPoint, mode: TrafficMode, utcSec?: number): Promise<number> {
    const body = {
      points: [
        { type: 'stop', lon: from.lon, lat: from.lat },
        { type: 'stop', lon: to.lon, lat: to.lat },
      ],
      transport: this.options.transport ?? 'truck',
      route_mode: 'fastest',
      traffic_mode: mode,
      ...(utcSec === undefined ? {} : { utc: utcSec }),
    };
    const url = `${this.baseUrl}?key=${encodeURIComponent(this.options.apiKey)}`;
    const response = await this.fetchFn(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(this.timeoutMs),
    });
    const text = await readBodyText(response);
    if (!response.ok) {
      throw new AdapterError(ADAPTER, `2GIS answered HTTP ${response.status}`, response.status >= 500 || response.status === 429);
    }
    return parseTwoGisDurationSec(parseJsonSafely(text));
  }

  /** Ближайшие 03:00 по заводу в будущем, секунды UTC. */
  private nextFreeFlowUtcSec(): number {
    const now = this.realNow();
    let at = startOfLocalDay(now, this.options.utcOffsetMin) + FREE_FLOW_LOCAL_HOUR * HOUR;
    if (at <= now) at += DAY;
    return Math.floor(at / 1_000);
  }

  private inCooldown(): boolean {
    return this.lastFailureAt !== null && this.realNow() - this.lastFailureAt < FAILURE_COOLDOWN_MS;
  }
}

/** Достаёт длительность первого маршрута из ответа 2GIS; бросает, если ответ не похож на ожидаемый. */
export function parseTwoGisDurationSec(body: unknown): number {
  if (!isRecord(body)) throw new AdapterError(ADAPTER, '2GIS response is not a JSON object', false);
  if (typeof body.status === 'string' && body.status !== 'OK') {
    throw new AdapterError(ADAPTER, `2GIS status ${body.status}`, false);
  }
  const first = Array.isArray(body.result) ? (body.result[0] as unknown) : undefined;
  const duration = isRecord(first) ? first.total_duration : undefined;
  if (typeof duration !== 'number' || !Number.isFinite(duration) || duration <= 0) {
    throw new AdapterError(ADAPTER, '2GIS response has no positive result[0].total_duration', false);
  }
  return duration;
}
