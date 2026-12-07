/**
 * Есть ли у локального сервера интернет.
 *
 * Итог = ручной флаг И результат проверки доступности:
 *  - ручной флаг — демо-переключатель «интернет выключен» (в проде — принудительный офлайн);
 *  - проверка — периодический HEAD к внешнему сервису (включается только вне демо).
 * От флага зависят облачные SMS (иначе — GSM-модем) и пробки (иначе — ETA без пробок).
 */
import type { AdapterLogger, Connectivity, Unsubscribe } from './types';
import { Emitter } from './util/emitter';
import type { FetchFn } from './util/http';

/** true — внешний сервис ответил (любым HTTP-статусом). */
export type ReachabilityProbe = () => Promise<boolean>;

export class ConnectivityMonitor implements Connectivity {
  private manualOnline = true;
  private probeOnline = true;
  private probeTimer: NodeJS.Timeout | null = null;
  /** Меняется при каждой остановке: «опоздавший» ответ старой проверки игнорируется. */
  private probeGeneration = 0;
  private readonly changes: Emitter<boolean>;

  constructor(private readonly log: AdapterLogger) {
    this.changes = new Emitter(log, 'connectivity.change');
  }

  isOnline(): boolean {
    return this.manualOnline && this.probeOnline;
  }

  setOnline(online: boolean): void {
    this.update(() => {
      this.manualOnline = online;
    });
  }

  onChange(listener: (online: boolean) => void): Unsubscribe {
    return this.changes.on(listener);
  }

  /** Запустить периодическую проверку доступности интернета. */
  startProbe(probe: ReachabilityProbe, intervalMs: number): void {
    this.stop();
    const generation = this.probeGeneration;
    const schedule = (delayMs: number): void => {
      this.probeTimer = setTimeout(() => void run(), delayMs);
      this.probeTimer.unref();
    };
    const run = async (): Promise<void> => {
      const reachable = await probe();
      if (generation !== this.probeGeneration) return; // остановлены, пока ждали ответа
      this.update(() => {
        this.probeOnline = reachable;
      });
      schedule(intervalMs);
    };
    schedule(0);
  }

  stop(): void {
    this.probeGeneration++;
    if (this.probeTimer) clearTimeout(this.probeTimer);
    this.probeTimer = null;
  }

  private update(mutate: () => void): void {
    const before = this.isOnline();
    mutate();
    const after = this.isOnline();
    if (before === after) return;
    this.log.info({ online: after, manual: this.manualOnline, probe: this.probeOnline }, 'internet connectivity changed');
    this.changes.emit(after);
  }
}

/**
 * Проверка через HEAD-запрос: любой HTTP-ответ (даже 404) означает, что интернет есть;
 * сетевая ошибка или тайм-аут — что его нет. Это и есть ответ проверки, а не проглоченная ошибка.
 */
export function httpReachabilityProbe(url: string, fetchFn: FetchFn = fetch, timeoutMs = 5_000): ReachabilityProbe {
  return async () => {
    try {
      const response = await fetchFn(url, { method: 'HEAD', signal: AbortSignal.timeout(timeoutMs) });
      await response.body?.cancel();
      return true;
    } catch {
      return false;
    }
  };
}
