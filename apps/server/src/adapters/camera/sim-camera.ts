/**
 * Симулятор камеры номеров на КПП. Симулятор демо «подвозит» машину — камера через
 * реалистичную задержку (300–1100 мс реального времени) выдаёт распознавание с ошибками,
 * зависящими от состояния номера и освещения (ночью — ИК-режим, читается хуже), и кадр события —
 * настоящее фото грузовика того же типа (demo-frame.ts). Дальше всё как с настоящей камерой:
 * сервис КПП исправляет номер по формату, ищет запись и решает, открывать ли шлагбаум.
 */
import type { VehicleType } from '@tz/shared';
import { normalizePlate } from '@tz/shared';
import type { PlateCameraRead } from '../types';
import { mulberry32, type Rng } from '../util/random';
import { BasePlateCamera, type CameraIdentity } from './base-camera';
import { demoFrame, frameLighting } from './demo-frame';
import { recognitionLatencyMs, simulateOcr, type CaptureQuality } from './ocr-noise';

export interface SimVehicle {
  plate: string;
  vehicleType: VehicleType;
  quality: CaptureQuality;
}

export interface SimPlateCameraOptions extends CameraIdentity {
  rng?: Rng;
  /** Пояс завода: ночной ИК-режим кадра — по местному времени (Казахстан — UTC+5). */
  utcOffsetMin?: number;
}

const DEFAULT_UTC_OFFSET_MIN = 300;

export class SimPlateCamera extends BasePlateCamera {
  readonly kind = 'sim';
  private online = true;
  private readonly rng: Rng;
  private readonly utcOffsetMin: number;
  /** Машины «в кадре»: таймер распознавания → отмена (при остановке камеры). */
  private readonly pending = new Map<NodeJS.Timeout, () => void>();

  constructor(options: SimPlateCameraOptions) {
    super(options);
    this.rng = options.rng ?? mulberry32(Date.now());
    this.utcOffsetMin = options.utcOffsetMin ?? DEFAULT_UTC_OFFSET_MIN;
  }

  /**
   * Машина подъехала к камере. Резолвится распознаванием (оно же уходит подписчикам)
   * или null, если камера выключена/остановлена. Никогда не отклоняется —
   * симулятор может вызывать «выстрелил и забыл».
   */
  simulateVehicle(vehicle: SimVehicle): Promise<PlateCameraRead | null> {
    if (!this.online) return Promise.resolve(null);
    const plate = normalizePlate(vehicle.plate);
    // Кадр снимается в момент срабатывания триггера, а не когда закончилось распознавание.
    const frame = demoFrame({ plate, vehicleType: vehicle.vehicleType }, this.clock.now(), this.utcOffsetMin);
    const lighting = frameLighting(frame);
    const latencyMs = recognitionLatencyMs(vehicle.quality, this.rng, lighting);
    const ocr = simulateOcr(plate, vehicle.quality, this.rng, lighting);
    return new Promise((resolve) => {
      const timer = setTimeout(() => {
        this.pending.delete(timer);
        resolve(this.online ? this.publish(ocr.raw, ocr.confidence, latencyMs, frame) : null);
      }, latencyMs);
      this.pending.set(timer, () => resolve(null));
    });
  }

  /**
   * Готовое распознавание машины, стоящей перед камерой (сценарий «грязный номер»): номер
   * прочитан плохо, но кадр — той самой машины.
   */
  ingestVehicle(vehicle: Omit<SimVehicle, 'quality'>, raw: string, confidence: number): PlateCameraRead {
    const frame = demoFrame({ plate: normalizePlate(vehicle.plate), vehicleType: vehicle.vehicleType }, this.clock.now(), this.utcOffsetMin);
    return this.ingest({ plate: raw, confidence, frame });
  }

  /** Отказ камеры для демо: распознаваний нет, оператор вводит номер вручную. */
  setOnline(online: boolean): void {
    this.online = online;
  }

  isOnline(): boolean {
    return this.online;
  }

  stop(): void {
    for (const [timer, cancel] of this.pending) {
      clearTimeout(timer);
      cancel();
    }
    this.pending.clear();
  }
}
