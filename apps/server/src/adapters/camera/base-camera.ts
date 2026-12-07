import type { Clock } from '../../core/clock';
import { AdapterError } from '../errors';
import type { AdapterLogger, AnprInput, CameraFrame, CameraKind, PlateCamera, PlateCameraRead, Unsubscribe } from '../types';
import { Emitter } from '../util/emitter';

export interface CameraIdentity {
  id: string;
  gateId: string;
  clock: Clock;
  log: AdapterLogger;
}

/**
 * Общая часть камер: поток распознаваний и приём готовых распознаваний извне.
 * Любая камера принимает ingest(): у ANPR-камеры это основной путь (вебхук),
 * у симулятора — браузерное OCR на демо-стенде поверх виртуальной камеры.
 */
export abstract class BasePlateCamera implements PlateCamera {
  abstract readonly kind: CameraKind;
  readonly id: string;
  readonly gateId: string;
  protected readonly clock: Clock;
  private readonly reads: Emitter<PlateCameraRead>;

  protected constructor(identity: CameraIdentity) {
    this.id = identity.id;
    this.gateId = identity.gateId;
    this.clock = identity.clock;
    this.reads = new Emitter(identity.log, `camera.${identity.id}.read`);
  }

  abstract isOnline(): boolean;
  abstract stop(): void;

  onRead(listener: (read: PlateCameraRead) => void): Unsubscribe {
    return this.reads.on(listener);
  }

  ingest(input: AnprInput): PlateCameraRead {
    const raw = input.plate.trim();
    if (raw === '') throw new AdapterError(`camera:${this.id}`, 'ANPR read has an empty plate', false);
    if (!Number.isFinite(input.confidence) || input.confidence < 0 || input.confidence > 1) {
      throw new AdapterError(`camera:${this.id}`, `ANPR confidence must be within 0..1, got ${input.confidence}`, false);
    }
    return this.publish(raw, input.confidence, input.recognitionMs ?? null, input.frame ?? null);
  }

  protected publish(raw: string, confidence: number, recognitionMs: number | null, frame: CameraFrame | null): PlateCameraRead {
    const read: PlateCameraRead = {
      cameraId: this.id,
      gateId: this.gateId,
      raw,
      confidence,
      at: this.clock.now(),
      recognitionMs,
      frame,
    };
    this.reads.emit(read);
    return read;
  }
}
