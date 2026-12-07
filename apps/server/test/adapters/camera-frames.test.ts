/**
 * Кадры камеры КПП: демо-камера снимает настоящее фото грузовика того же типа (стабильно по номеру),
 * ночью — в ИК-режиме по местному времени завода.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CAMERA_PHOTOS, VEHICLE_TYPES, cameraPhoto, frontPhotoFor } from '@tz/shared';
import { demoFrame, isPlantNight, toPlateQuad } from '../../src/adapters/camera/demo-frame';
import { SimPlateCamera } from '../../src/adapters/camera/sim-camera';
import type { PlateCameraRead } from '../../src/adapters/types';
import { FixedClock } from '../../src/core/clock';
import { createTestLogger } from './helpers';

const OFFSET = 300; // UTC+5
/** 29.11.2026 hh:mm по заводу. */
const local = (h: number, m = 0) => Date.UTC(2026, 10, 29, h, m) - OFFSET * 60_000;

describe('demoFrame', () => {
  it('одна машина — всегда один кадр; кадр подходит к типу машины', () => {
    for (const type of VEHICLE_TYPES) {
      for (const plate of ['245KZA02', '777ABC09', '018CEM05']) {
        const a = demoFrame({ plate, vehicleType: type }, local(9), OFFSET);
        const b = demoFrame({ plate, vehicleType: type }, local(15), OFFSET);
        expect(a).toEqual(b);
        if (a.kind !== 'demo') throw new Error('demo frame expected');
        const photo = cameraPhoto(a.photoId)!;
        expect(photo.view).toBe('front');
        expect(photo.suits).toContain(type);
        expect(a.photoId).toBe(frontPhotoFor(type, plate).id);
      }
    }
  });

  it('у разных машин кадры разные (выбор по номеру, а не один на всех)', () => {
    const plates = Array.from({ length: 40 }, (_, i) => `${String(100 + i)}KZA02`);
    const ids = new Set(plates.map((plate) => frontPhotoFor('dump_truck', plate).id));
    const tippers = CAMERA_PHOTOS.filter((p) => p.view === 'front' && p.suits.includes('dump_truck'));
    expect(ids.size).toBe(tippers.length);
  });

  it('ночь по заводу — с 20:00 до 06:00', () => {
    expect(isPlantNight(local(19, 59), OFFSET)).toBe(false);
    expect(isPlantNight(local(20, 0), OFFSET)).toBe(true);
    expect(isPlantNight(local(23, 30), OFFSET)).toBe(true);
    expect(isPlantNight(local(5, 59), OFFSET)).toBe(true);
    expect(isPlantNight(local(6, 0), OFFSET)).toBe(false);
    expect(demoFrame({ plate: '245KZA02', vehicleType: 'cement_tanker' }, local(21), OFFSET)).toMatchObject({ night: true });
  });

  describe('углы номера из вебхука → TL, TR, BR, BL', () => {
    // Номер на кадре с лёгким наклоном и перспективой.
    const TL: [number, number] = [100, 200];
    const TR: [number, number] = [300, 205];
    const BR: [number, number] = [298, 250];
    const BL: [number, number] = [102, 246];
    const ORDERED = [TL, TR, BR, BL];

    it('правильный порядок — как есть', () => {
      expect(toPlateQuad(ORDERED)).toEqual(ORDERED);
      expect(toPlateQuad([TR, BR, BL, TL])).toEqual(ORDERED); // начали не с того угла
    });

    it('«бантик» TL, TR, BL, BR и обход против часовой — приводятся к TL, TR, BR, BL', () => {
      expect(toPlateQuad([TL, TR, BL, BR])).toEqual(ORDERED);
      expect(toPlateQuad([TL, BL, BR, TR])).toEqual(ORDERED);
    });

    it('невыпуклый, вырожденный, за кадром или не 4 конечные точки — null', () => {
      expect(toPlateQuad([TL, TR, [200, 210], BL])).toBeNull(); // угол вдавлен внутрь
      expect(toPlateQuad([[1, 2], [3, 4], [5, 6], [7, 8]])).toBeNull(); // на одной прямой
      expect(toPlateQuad([[0, 0], [3, 0], [3, 3], [0, 3]])).toBeNull(); // 9 px² — не номер
      expect(toPlateQuad(ORDERED, { width: 250, height: 1080 })).toBeNull(); // правые углы за кадром
      expect(toPlateQuad(ORDERED, { width: 1920, height: 1080 })).toEqual(ORDERED);
      expect(toPlateQuad(ORDERED, { width: 0, height: 0 })).toEqual(ORDERED); // размер неизвестен
      expect(toPlateQuad([TL, TR, BR])).toBeNull();
      expect(toPlateQuad([TL, TR, BR, [Number.NaN, 8]])).toBeNull();
      expect(toPlateQuad(undefined)).toBeNull();
    });
  });
});

describe('SimPlateCamera: кадр события', () => {
  afterEach(() => vi.useRealTimers());

  it('кадр снят в момент срабатывания: фото машины по настоящему номеру, а не по ошибке OCR', async () => {
    vi.useFakeTimers();
    const camera = new SimPlateCamera({
      id: 'cam_gate1',
      gateId: 'gate1',
      clock: new FixedClock(local(22, 10)),
      log: createTestLogger(),
      utcOffsetMin: OFFSET,
    });
    const pending = camera.simulateVehicle({ plate: '245 kza 02', vehicleType: 'cement_tanker', quality: 'dirty' });
    // Грязный номер ночью камера распознаёт дольше всего — до 1,1 с.
    await vi.advanceTimersByTimeAsync(1_100);
    const read = (await pending) as PlateCameraRead;
    expect(read.frame).toEqual({ kind: 'demo', photoId: frontPhotoFor('cement_tanker', '245KZA02').id, night: true });
  });

  it('готовое «грязное» распознавание той же машины — с её кадром; внешнее OCR — без кадра', () => {
    const camera = new SimPlateCamera({ id: 'c', gateId: 'g', clock: new FixedClock(local(10)), log: createTestLogger() });
    const read = camera.ingestVehicle({ plate: '245KZA02', vehicleType: 'dump_truck' }, '245KZAO2', 0.61);
    expect(read).toMatchObject({ raw: '245KZAO2', confidence: 0.61 });
    expect(read.frame).toEqual({ kind: 'demo', photoId: frontPhotoFor('dump_truck', '245KZA02').id, night: false });
    expect(camera.ingest({ plate: '245KZA02', confidence: 0.9 }).frame).toBeNull();
  });
});
