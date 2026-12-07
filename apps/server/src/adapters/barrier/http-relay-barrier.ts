/**
 * Шлагбаум через сетевое реле с HTTP-управлением (ESP/Shelly-подобные модули, контроллеры СКУД).
 *
 * Команда — POST на URL реле; в URL можно подставить {action} (open|close) и {gateId}.
 * Тело — JSON { gateId, action } для реле, которые принимают команду в теле.
 * Любой ответ 2xx — команда принята.
 */
import type { Clock } from '../../core/clock';
import { AdapterError } from '../errors';
import type { AdapterLogger, LaneDetectors } from '../types';
import { readBodyText, type FetchFn } from '../util/http';
import { TimedBarrier, type BarrierActuator, type BarrierTimings } from './timed-barrier';

export interface HttpRelayOptions {
  url: string;
  gateId: string;
  timeoutMs?: number;
  fetchFn?: FetchFn;
}

export class HttpRelayActuator implements BarrierActuator {
  private readonly timeoutMs: number;
  private readonly fetchFn: FetchFn;

  constructor(private readonly options: HttpRelayOptions) {
    this.timeoutMs = options.timeoutMs ?? 3_000;
    this.fetchFn = options.fetchFn ?? fetch;
  }

  open(): Promise<void> {
    return this.send('open');
  }

  close(): Promise<void> {
    return this.send('close');
  }

  private async send(action: 'open' | 'close'): Promise<void> {
    const { gateId } = this.options;
    const url = this.options.url.replaceAll('{action}', action).replaceAll('{gateId}', encodeURIComponent(gateId));
    let response: Response;
    try {
      response = await this.fetchFn(url, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ gateId, action }),
        signal: AbortSignal.timeout(this.timeoutMs),
      });
    } catch (err) {
      throw new AdapterError('barrier:http_relay', `Relay did not accept "${action}"`, true, { cause: err });
    }
    await readBodyText(response);
    if (!response.ok) {
      throw new AdapterError('barrier:http_relay', `Relay answered HTTP ${response.status} to "${action}"`, response.status >= 500);
    }
  }
}

export interface HttpRelayBarrierOptions {
  id: string;
  url: string;
  clock: Clock;
  log: AdapterLogger;
  timings?: Partial<BarrierTimings>;
  timeoutMs?: number;
  fetchFn?: FetchFn;
  /** Петля и ИК-луч полосы (дискретные входы); null — датчиков нет. */
  detectors?: LaneDetectors | null;
}

export class HttpRelayBarrier extends TimedBarrier {
  constructor(options: HttpRelayBarrierOptions) {
    super({
      id: options.id,
      kind: 'http_relay',
      clock: options.clock,
      log: options.log,
      timings: options.timings,
      detectors: options.detectors ?? null,
      actuator: new HttpRelayActuator({
        url: options.url,
        gateId: options.id,
        timeoutMs: options.timeoutMs,
        fetchFn: options.fetchFn,
      }),
    });
  }
}
