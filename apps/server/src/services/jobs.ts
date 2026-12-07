/**
 * Фоновые задачи сервера. Периоды — в виртуальном времени (в демо ×10 минутная задача
 * идёт каждые 6 с реального): алгоритмы корректно работают с любым шагом dt.
 */
import { HOUR, MINUTE } from '@tz/shared';
import type { Ticker } from '../core/clock';
import type { Services } from './index';

export function registerJobs(ticker: Ticker, s: Services): void {
  // ИИ: истёкшие предложения, прогнозы без GPS, остановки в пути, перепланирование и вызовы.
  ticker.every('planner', MINUTE, (now) => s.planner.tick(now));
  ticker.every('reminders', MINUTE, (now) => s.reminders.run(now));
  // Расход сырья и выпуск цемента, прогноз склада и тревоги дефицита.
  ticker.every('stock', MINUTE, (_now, dt) => s.stock.tick(dt));
  ticker.every('auto-exit', MINUTE, (now) => s.completion.autoCompleteExits(now));
  ticker.every('onec-outbox', 15_000, (now) => s.integration.deliver(now));
  ticker.every('sms-retry', 30_000, () => s.sms.retryQueued());
  // Снимки ANPR-камер старше срока хранения и без распознавания в журнале.
  ticker.every('snapshots-prune', 6 * HOUR, () => s.gate.pruneSnapshots());
}
