/**
 * ANPR-камера со встроенным распознаванием (Hikvision, Dahua, Uniview и т. п.), которая
 * сама шлёт результаты HTTP-вебхуком. Маршрут POST /api/hw/anpr вызывает ingest().
 *
 * Камера в сети, если мы слышали её недавно (распознавание или heartbeat). Без heartbeat
 * ночью, когда машин нет, камера будет считаться «не в сети» — поэтому в проде
 * её heartbeat-события нужно направлять в heartbeat().
 */
import type { AnprInput, PlateCameraRead } from '../types';
import { BasePlateCamera, type CameraIdentity } from './base-camera';

export interface HttpAnprCameraOptions extends CameraIdentity {
  /** Через сколько реальных мс тишины камера считается недоступной. */
  staleAfterMs?: number;
  /** Реальное время — тишина камеры измеряется в настоящих минутах, а не виртуальных. */
  realNow?: () => number;
}

export class HttpAnprCamera extends BasePlateCamera {
  readonly kind = 'http_anpr';
  private lastContactAt: number | null = null;
  private readonly staleAfterMs: number;
  private readonly realNow: () => number;

  constructor(options: HttpAnprCameraOptions) {
    super(options);
    this.staleAfterMs = options.staleAfterMs ?? 10 * 60_000;
    this.realNow = options.realNow ?? Date.now;
  }

  override ingest(input: AnprInput): PlateCameraRead {
    // Даже мусорное распознавание доказывает, что камера жива.
    this.heartbeat();
    return super.ingest(input);
  }

  heartbeat(): void {
    this.lastContactAt = this.realNow();
  }

  isOnline(): boolean {
    return this.lastContactAt !== null && this.realNow() - this.lastContactAt <= this.staleAfterMs;
  }

  stop(): void {
    // Вебхук-камера не держит ни таймеров, ни соединений.
  }
}
