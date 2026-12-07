import { correctPlateOcr } from '@tz/shared';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { FixedClock } from '../../src/core/clock';
import { AdapterError } from '../../src/adapters/errors';
import { HttpAnprCamera } from '../../src/adapters/camera/http-anpr-camera';
import {
  OCR_CONFUSIONS,
  simulateOcr,
  type CaptureLighting,
  type CaptureQuality,
} from '../../src/adapters/camera/ocr-noise';
import { SimPlateCamera } from '../../src/adapters/camera/sim-camera';
import type { PlateCameraRead } from '../../src/adapters/types';
import { mulberry32 } from '../../src/adapters/util/random';
import { DEFAULT_PARAMS } from '../../src/domain/params';
import { createTestLogger } from './helpers';

const PLATES = ['245KZA02', '512BSO09', '108ZIG17', '777OOO01', '330AB14'];
const SAMPLES = 4_000;

interface Stats {
  exactRate: number;
  meanConfidence: number;
  /** Доля распознаваний, которые домен вернёт к верному номеру коррекцией по формату. */
  recoveredRate: number;
  /** Искажения, которых не бывает у настоящей камеры (должно быть 0). */
  unexplained: number;
}

function measure(quality: CaptureQuality): Stats {
  const rng = mulberry32(2026);
  let exact = 0;
  let recovered = 0;
  let confidenceSum = 0;
  let unexplained = 0;
  for (let i = 0; i < SAMPLES; i++) {
    const plate = PLATES[i % PLATES.length]!;
    const read = simulateOcr(plate, quality, rng);
    if (!isExplainableError(plate, read.raw)) unexplained++;
    if (read.raw === plate) exact++;
    if (correctPlateOcr(read.raw).plate === plate) recovered++;
    confidenceSum += read.confidence;
  }
  return {
    exactRate: exact / SAMPLES,
    meanConfidence: confidenceSum / SAMPLES,
    recoveredRate: recovered / SAMPLES,
    unexplained,
  };
}

/** Ошибка объяснима, если это замены из таблицы путаниц и не больше одного потерянного символа. */
function isExplainableError(plate: string, raw: string): boolean {
  const onlyConfusions = (a: string, b: string) =>
    a.length === b.length && [...a].every((ch, i) => ch === b[i] || OCR_CONFUSIONS[ch] === b[i]);
  if (raw.length === plate.length) return onlyConfusions(plate, raw);
  if (raw.length !== plate.length - 1) return false;
  return [...plate].some((_, i) => onlyConfusions(plate.slice(0, i) + plate.slice(i + 1), raw));
}

describe('simulateOcr: распределение ошибок по качеству кадра', () => {
  const good = measure('good');
  const night = measure('night');
  const dirty = measure('dirty');

  it('ошибки только «камерные»: путаницы похожих символов и потеря символа', () => {
    expect([good.unexplained, night.unexplained, dirty.unexplained]).toEqual([0, 0, 0]);
  });

  it('чистый номер днём почти всегда читается точно и уверенно', () => {
    expect(good.exactRate).toBeGreaterThan(0.95);
    expect(good.meanConfidence).toBeGreaterThan(0.9);
  });

  it('ночь и грязь — больше ошибок и ниже уверенность, грязь хуже ночи', () => {
    expect(night.exactRate).toBeLessThan(good.exactRate);
    expect(dirty.exactRate).toBeLessThan(night.exactRate);
    expect(dirty.exactRate).toBeGreaterThan(0.4);
    expect(dirty.exactRate).toBeLessThan(0.8);
    expect(good.meanConfidence).toBeGreaterThan(night.meanConfidence);
    expect(night.meanConfidence).toBeGreaterThan(dirty.meanConfidence);
  });

  it('коррекция по формату возвращает часть ошибок: путаницы букв и цифр исправимы', () => {
    expect(dirty.recoveredRate).toBeGreaterThan(dirty.exactRate + 0.05);
  });

  it('уверенность падает с каждой ошибкой', () => {
    const rng = mulberry32(7);
    const byErrors = new Map<number, number[]>();
    for (let i = 0; i < SAMPLES; i++) {
      const read = simulateOcr('245KZA02', 'dirty', rng);
      byErrors.set(read.errors, [...(byErrors.get(read.errors) ?? []), read.confidence]);
    }
    const mean = (xs: number[]) => xs.reduce((s, x) => s + x, 0) / xs.length;
    expect(mean(byErrors.get(0)!)).toBeGreaterThan(mean(byErrors.get(1)!));
  });
});

describe('simulateOcr: ночью (ИК-режим) камера чаще не уверена', () => {
  /** Ниже этой уверенности КПП не открывает сам — охрана подтверждает («подтвердите»). */
  const AUTO_OPEN = DEFAULT_PARAMS.plates.autoOpenConfidence;

  function unsureShare(quality: CaptureQuality, lighting: CaptureLighting): number {
    const rng = mulberry32(2026);
    let unsure = 0;
    for (let i = 0; i < SAMPLES; i++) {
      if (simulateOcr(PLATES[i % PLATES.length]!, quality, rng, lighting).confidence < AUTO_OPEN) unsure++;
    }
    return unsure / SAMPLES;
  }

  /** Смесь кадров дня симулятора: 85 % чистых номеров, 10 % грязных, 5 % бликов. */
  const mixed = (lighting: CaptureLighting) =>
    0.85 * unsureShare('good', lighting) + 0.1 * unsureShare('dirty', lighting) + 0.05 * unsureShare('night', lighting);

  it('чистый номер: днём почти всегда уверенно, ночью — примерно каждый третий кадр «подтвердите»', () => {
    expect(unsureShare('good', 'day')).toBeLessThan(0.05);
    expect(unsureShare('good', 'night')).toBeGreaterThan(0.2);
    expect(unsureShare('good', 'night')).toBeLessThan(0.45);
  });

  it('грязный номер ночью — ещё хуже, чем днём', () => {
    const rng = () => mulberry32(11);
    const meanConfidence = (lighting: CaptureLighting) => {
      const r = rng();
      let sum = 0;
      for (let i = 0; i < SAMPLES; i++) sum += simulateOcr('245KZA02', 'dirty', r, lighting).confidence;
      return sum / SAMPLES;
    };
    expect(meanConfidence('night')).toBeLessThan(meanConfidence('day') - 0.05);
  });

  it('за смену: ночью охрана подтверждает номер как минимум вдвое чаще, чем днём', () => {
    expect(mixed('night')).toBeGreaterThan(2 * mixed('day'));
    expect(mixed('night')).toBeGreaterThan(0.3);
  });

  it('по умолчанию — день: прежнее поведение не меняется', () => {
    const a = simulateOcr('245KZA02', 'good', mulberry32(5));
    const b = simulateOcr('245KZA02', 'good', mulberry32(5), 'day');
    expect(a).toEqual(b);
  });
});

describe('SimPlateCamera', () => {
  afterEach(() => vi.useRealTimers());

  it('ночью (кадр в ИК-режиме) уверенность по тем же машинам ниже, чем днём', async () => {
    vi.useFakeTimers();
    const DAY_NOON = Date.UTC(2026, 10, 29, 7, 0); // 12:00 по заводу (UTC+5)
    const NIGHT = Date.UTC(2026, 10, 29, 17, 0); // 22:00 по заводу
    const unsure = async (at: number) => {
      const camera = new SimPlateCamera({
        id: 'c',
        gateId: 'g',
        clock: new FixedClock(at),
        log: createTestLogger(),
        rng: mulberry32(3),
      });
      let count = 0;
      for (let i = 0; i < 200; i++) {
        const pending = camera.simulateVehicle({ plate: PLATES[i % PLATES.length]!, vehicleType: 'dump_truck', quality: 'good' });
        vi.advanceTimersByTime(1_200);
        const read = await pending;
        expect(read!.frame).toMatchObject({ kind: 'demo', night: at === NIGHT });
        if (read!.confidence < DEFAULT_PARAMS.plates.autoOpenConfidence) count++;
      }
      return count;
    };
    const day = await unsure(DAY_NOON);
    const night = await unsure(NIGHT);
    expect(day).toBeLessThan(10);
    expect(night).toBeGreaterThan(40);
  });

  it('выдаёт распознавание через 300–900 мс реального времени', async () => {
    vi.useFakeTimers();
    const camera = new SimPlateCamera({
      id: 'cam_gate1',
      gateId: 'gate1',
      clock: new FixedClock(1_000),
      log: createTestLogger(),
      rng: mulberry32(1),
    });
    const reads: PlateCameraRead[] = [];
    camera.onRead((r) => reads.push(r));

    const pending = camera.simulateVehicle({ plate: '245 kza 02', vehicleType: 'dump_truck', quality: 'good' });
    vi.advanceTimersByTime(299);
    expect(reads).toHaveLength(0);
    vi.advanceTimersByTime(601);
    const read = await pending;
    expect(reads).toEqual([read]);
    expect(read).toMatchObject({ cameraId: 'cam_gate1', gateId: 'gate1', at: 1_000 });
    expect(read!.recognitionMs).toBeGreaterThanOrEqual(300);
    expect(read!.recognitionMs).toBeLessThanOrEqual(900);
  });

  it('остановка и отказ камеры дают null, а не исключение', async () => {
    vi.useFakeTimers();
    const camera = new SimPlateCamera({ id: 'c', gateId: 'g', clock: new FixedClock(0), log: createTestLogger() });
    const pending = camera.simulateVehicle({ plate: '245KZA02', vehicleType: 'dump_truck', quality: 'night' });
    camera.stop();
    await expect(pending).resolves.toBeNull();
    camera.setOnline(false);
    await expect(camera.simulateVehicle({ plate: '245KZA02', vehicleType: 'dump_truck', quality: 'good' })).resolves.toBeNull();
  });

  it('принимает внешнее распознавание (браузерное OCR демо)', () => {
    const camera = new SimPlateCamera({ id: 'c', gateId: 'g', clock: new FixedClock(5), log: createTestLogger() });
    expect(camera.ingest({ plate: ' 245KZA02 ', confidence: 0.8 })).toMatchObject({
      raw: '245KZA02',
      confidence: 0.8,
      at: 5,
      recognitionMs: null,
    });
  });
});

describe('HttpAnprCamera', () => {
  it('онлайн, пока камера недавно выходила на связь', () => {
    let now = 0;
    const camera = new HttpAnprCamera({
      id: 'cam_gate1',
      gateId: 'gate1',
      clock: new FixedClock(0),
      log: createTestLogger(),
      staleAfterMs: 60_000,
      realNow: () => now,
    });
    expect(camera.isOnline()).toBe(false);
    camera.ingest({ plate: '245KZA02', confidence: 0.93, recognitionMs: 410 });
    expect(camera.isOnline()).toBe(true);
    now = 61_000;
    expect(camera.isOnline()).toBe(false);
    camera.heartbeat();
    expect(camera.isOnline()).toBe(true);
  });

  it('отвергает пустой номер и уверенность вне 0..1, но считает это признаком жизни', () => {
    const camera = new HttpAnprCamera({ id: 'c', gateId: 'g', clock: new FixedClock(0), log: createTestLogger() });
    expect(() => camera.ingest({ plate: '  ', confidence: 0.9 })).toThrow(AdapterError);
    expect(() => camera.ingest({ plate: '245KZA02', confidence: 93 })).toThrow(/0\.\.1/);
    expect(camera.isOnline()).toBe(true);
  });
});
