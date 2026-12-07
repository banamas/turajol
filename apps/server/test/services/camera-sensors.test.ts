/**
 * Настоящие кадры и датчики через сервисы:
 *  - кадр распознавания: демо-камера — фото библиотеки по типу и номеру машины (ночью — ИК-режим),
 *    ANPR-камера — снимок сохраняется в <DATA_DIR>/snapshots, ссылка камеры — как есть, ручной ввод — без кадра;
 *  - датчики полосы КПП в состоянии КПП и в событиях SSE 'gate' (только при изменении);
 *  - датчики весовой: вес не фиксируется, пока перекрыт ИК-луч; светофоры и проверка нуля;
 *    почему вес не записывается (captureBlock); колесо на краю дольше ~20 с — тревога и подсказка
 *    водителю; обрыв связи с терминалом — очередь на другие весы, тревога диспетчеру.
 */
import { existsSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import type { AlertType, GateStateDTO, ScaleStateDTO, ServerEvent } from '@tz/shared';
import { frontPhotoFor } from '@tz/shared';
import type { PlatformSensors } from '../../src/adapters';
import { isAppError } from '../../src/core/errors';
import { plateReadsRepo, waybillsRepo } from '../../src/db/repos';
import type { Actor } from '../../src/services';
import { createHarness, type Harness } from './harness';
import { tinyJpeg, tinyPng } from './images';

const DISPATCHER: Actor = { kind: 'staff', userId: 'staff_dispatcher', role: 'dispatcher' };
const UNKNOWN = '999ZZZ09';
const QUAD: [number, number][] = [
  [800, 630],
  [930, 632],
  [929, 666],
  [799, 664],
];

let h: Harness;
let dir: string | null = null;

afterEach(() => {
  h.close();
  if (dir) rmSync(dir, { recursive: true, force: true });
  dir = null;
});

function withStorage(): Harness {
  dir = mkdtempSync(join(tmpdir(), 'tz-snapshots-'));
  h = createHarness({ snapshotDir: join(dir, 'snapshots') });
  return h;
}

function errorOf(fn: () => unknown): { code: string; details: unknown } {
  try {
    fn();
  } catch (err) {
    if (isAppError(err)) return { code: err.code, details: err.details };
    throw err;
  }
  throw new Error('expected an AppError');
}

describe('кадр распознавания', () => {
  it('демо-камера: фото грузовика того же типа, стабильно по номеру; ночью — ИК-режим', () => {
    h = createHarness();
    h.camera.ingestVehicle({ plate: UNKNOWN, vehicleType: 'cement_tanker' }, UNKNOWN, 0.95);
    const day = h.services.gate.state('gate1').lastRead!;
    const photoId = frontPhotoFor('cement_tanker', UNKNOWN).id;
    expect(day.snapshot).toEqual({ kind: 'demo', photoId, night: false });
    // Кадр — часть записи распознавания в журнале, а не вычисляется заново.
    expect(plateReadsRepo.getById(h.db, day.id)!.snapshot).toEqual(day.snapshot);

    h.clock.set(h.at('22:15'));
    h.camera.ingestVehicle({ plate: UNKNOWN, vehicleType: 'cement_tanker' }, '999ZZZ08', 0.7);
    expect(h.services.gate.state('gate1').lastRead!.snapshot).toEqual({ kind: 'demo', photoId, night: true });
  });

  it('ручной ввод и QR-пропуск — без кадра', () => {
    h = createHarness();
    const { read } = h.services.gate.handleRead({
      gateId: 'gate1',
      cameraId: 'browser',
      raw: UNKNOWN,
      confidence: 1,
      source: 'manual',
      recognitionMs: null,
    });
    expect(read.snapshot).toBeNull();
  });

  it('ANPR-камера прислала JPEG: снимок на диске, размер — из заголовка файла, углы номера сохранены', () => {
    withStorage();
    const read = h.services.gate.ingestAnpr({
      cameraId: 'cam_gate1',
      plate: UNKNOWN,
      confidence: 0.93,
      imageBase64: tinyJpeg(1920, 1080).toString('base64'),
      imageWidth: 640, // камера ошиблась в поле — верим файлу
      imageHeight: 480,
      plateQuad: QUAD,
    });
    expect(read.snapshot).toEqual({ kind: 'url', url: `/api/snapshots/${read.id}.jpg`, width: 1920, height: 1080, plateQuad: QUAD });
    expect(existsSync(join(dir!, 'snapshots', `${read.id}.jpg`))).toBe(true);
    expect(h.services.gate.snapshotFile(read.id)).toMatchObject({ contentType: 'image/jpeg' });
    expect(plateReadsRepo.getById(h.db, read.id)!.snapshot).toEqual(read.snapshot);
  });

  it('PNG и data:-ссылка тоже принимаются; тип файла отдаётся по содержимому', () => {
    withStorage();
    const read = h.services.gate.ingestAnpr({
      cameraId: 'cam_gate1',
      plate: UNKNOWN,
      confidence: 0.9,
      imageBase64: `data:image/png;base64,${tinyPng(1280, 720).toString('base64')}`,
    });
    expect(read.snapshot).toMatchObject({ kind: 'url', width: 1280, height: 720, plateQuad: null });
    expect(h.services.gate.snapshotFile(read.id)!.contentType).toBe('image/png');
  });

  it('не JPEG/PNG или больше 3 МБ — ошибка валидации, распознавание не записано', () => {
    withStorage();
    const before = plateReadsRepo.list(h.db, { limit: 1_000 }).length;
    const notImage = errorOf(() =>
      h.services.gate.ingestAnpr({ cameraId: 'cam_gate1', plate: UNKNOWN, confidence: 0.9, imageBase64: Buffer.from('<svg/>').toString('base64') }),
    );
    expect(notImage.code).toBe('validation');
    const huge = errorOf(() =>
      h.services.gate.ingestAnpr({
        cameraId: 'cam_gate1',
        plate: UNKNOWN,
        confidence: 0.9,
        imageBase64: tinyJpeg(4000, 3000, 3 * 1024 * 1024).toString('base64'),
      }),
    );
    expect(huge.code).toBe('validation');
    expect(errorOf(() => h.services.gate.ingestAnpr({ cameraId: 'cam_gate1', plate: UNKNOWN, confidence: 0.9, imageBase64: '@@@' })).code).toBe(
      'validation',
    );
    expect(plateReadsRepo.list(h.db, { limit: 1_000 })).toHaveLength(before);
  });

  it('ссылка на кадр в камере хранится как есть; не http(s) — отказ', () => {
    h = createHarness();
    const url = 'http://192.168.1.64/ISAPI/Streaming/channels/1/picture?ts=1';
    const read = h.services.gate.ingestAnpr({
      cameraId: 'cam_gate1',
      plate: UNKNOWN,
      confidence: 0.9,
      imageUrl: url,
      imageWidth: 2688,
      imageHeight: 1520,
      plateQuad: QUAD,
    });
    expect(read.snapshot).toEqual({ kind: 'url', url, width: 2688, height: 1520, plateQuad: QUAD });
    const noSize = h.services.gate.ingestAnpr({ cameraId: 'cam_gate1', plate: UNKNOWN, confidence: 0.9, imageUrl: url });
    expect(noSize.snapshot).toMatchObject({ width: 0, height: 0, plateQuad: null });
    expect(errorOf(() => h.services.gate.ingestAnpr({ cameraId: 'cam_gate1', plate: UNKNOWN, confidence: 0.9, imageUrl: 'file:///etc/passwd' })).code).toBe(
      'validation',
    );
  });

  it('хранилище не настроено — распознавание проходит без кадра, в журнале предупреждение', () => {
    h = createHarness();
    const read = h.services.gate.ingestAnpr({
      cameraId: 'cam_gate1',
      plate: UNKNOWN,
      confidence: 0.9,
      imageBase64: tinyJpeg(640, 480).toString('base64'),
    });
    expect(read.snapshot).toBeNull();
    expect(read.decision).toBe('manual');
    expect(h.log.records.some((r) => r.level === 'warn' && r.msg?.includes('snapshot storage'))).toBe(true);
  });

  it('чистка: снимки без распознавания и старше срока хранения удаляются, свои остаются', () => {
    withStorage();
    const read = h.services.gate.ingestAnpr({
      cameraId: 'cam_gate1',
      plate: UNKNOWN,
      confidence: 0.9,
      imageBase64: tinyJpeg(640, 480).toString('base64'),
    });
    const folder = join(dir!, 'snapshots');
    writeFileSync(join(folder, 'pr_orphan000001.jpg'), tinyJpeg(10, 10));
    writeFileSync(join(folder, 'notes.txt'), 'не наш файл');
    h.services.gate.pruneSnapshots();
    expect(existsSync(join(folder, `${read.id}.jpg`))).toBe(true);
    expect(existsSync(join(folder, 'pr_orphan000001.jpg'))).toBe(false);
    expect(existsSync(join(folder, 'notes.txt'))).toBe(true);

    const old = new Date(Date.now() - 100 * 24 * 60 * 60_000);
    utimesSync(join(folder, `${read.id}.jpg`), old, old);
    h.services.gate.pruneSnapshots();
    expect(existsSync(join(folder, `${read.id}.jpg`))).toBe(false);
  });
});

describe('датчики полосы КПП', () => {
  it('в состоянии КПП и в событиях SSE — только при изменении', async () => {
    h = createHarness();
    const events: GateStateDTO[] = [];
    h.bus.subscribeClient((e: ServerEvent) => {
      if (e.type === 'gate') events.push(e.data);
    });
    expect(h.services.gate.state('gate1').sensors).toEqual({
      loopOccupied: false,
      irBeamBlocked: false,
      trafficLight: 'red',
      controllerOnline: true,
    });

    h.barrier.setLane({ loopOccupied: true, irBeamBlocked: false });
    h.barrier.setLane({ loopOccupied: true, irBeamBlocked: false });
    expect(events).toHaveLength(1);
    expect(events[0]!.sensors).toMatchObject({ loopOccupied: true, trafficLight: 'red' });

    await h.barrier.open();
    expect(events.at(-1)!.sensors).toMatchObject({ loopOccupied: true, trafficLight: 'green' });
    const afterOpen = events.length;
    expect(afterOpen).toBe(2); // смена стрелы и светофора — одно событие, а не два

    h.barrier.setLane({ loopOccupied: true, irBeamBlocked: true });
    h.barrier.setLane({ loopOccupied: false, irBeamBlocked: false });
    expect(events.slice(afterOpen).map((e) => e.sensors.irBeamBlocked)).toEqual([true, false]);
  });
});

describe('датчики весовой', () => {
  const PLATE = '347KTX02';
  const clear = (total: number): PlatformSensors => ({
    cellsKg: [0.08, 0.08, 0.4, 0.38, 0.03, 0.03].map((s) => Math.round(s * total)),
    entryBeamBlocked: false,
    exitBeamBlocked: false,
  });
  const entryBlocked = (total: number): PlatformSensors => ({ ...clear(total), entryBeamBlocked: true });

  interface Admitted {
    visitId: string;
    driverId: string;
    plate: string;
    scale: 'wb1' | 'wb2';
  }

  /**
   * Машина на КПП пропущена и назначена на весы (свой водитель на каждый номер).
   * declaredKg — у машины есть э-ТТН с этим весом; без него рейс без накладной (вердикта нет).
   */
  function admitted(phone: string, plate: string, slot = '08:00', declaredKg: number | null = null): Admitted {
    const s = h.services;
    const { demoCode } = s.auth.requestCode(phone);
    const { driver } = s.auth.verifyCode({ phone, code: demoCode!, name: 'Водитель', lang: 'ru' });
    s.driver.addVehicle(driver.id, { plate, type: 'dump_truck' });
    if (declaredKg !== null) {
      waybillsRepo.create(h.db, {
        kind: 'ettn',
        number: `ЭТТН-${plate}`,
        supplierId: 'sup_clay2',
        materialId: 'clay',
        plate,
        driverId: driver.id,
        declaredNetKg: declaredKg,
        issuedAt: h.clock.now(),
        status: 'issued',
        visitId: null,
      });
    }
    const actor: Actor = { kind: 'driver', driverId: driver.id };
    const visit = s.driver.book(
      driver.id,
      { plate, materialId: 'clay', supplierId: 'sup_clay2', waybillId: null, slotStart: h.at(slot) },
      actor,
    );
    s.demo.arrive(visit.id);
    s.planner.call(visit.id, DISPATCHER);
    s.gate.handleRead({ gateId: 'gate1', cameraId: 'browser', raw: plate, confidence: 1, source: 'manual', recognitionMs: null });
    const row = s.visits.get(visit.id);
    expect(row.status).toBe('at_gate');
    return { visitId: visit.id, driverId: driver.id, plate, scale: row.weighbridgeId as 'wb1' | 'wb2' };
  }

  function admittedTruck(declaredKg: number | null = null): Admitted {
    return admitted('+77015550001', PLATE, '08:00', declaredKg);
  }

  const openAlerts = (type: AlertType) =>
    h.services.alerts.list('open').filter((a) => a.type === type);
  const notices = (driverId: string, kind: string) =>
    h.services.notifications.list(driverId).filter((n) => n.kind === kind);
  function scaleEvents(): ScaleStateDTO[] {
    const events: ScaleStateDTO[] = [];
    h.bus.subscribeClient((e: ServerEvent) => {
      if (e.type === 'scale') events.push(e.data);
    });
    return events;
  }

  it('пока луч въезда перекрыт, вес не фиксируется ни сам, ни кнопкой; причина — beam_blocked', () => {
    h = createHarness({ aiMode: 'auto' });
    const s = h.services;
    const { visitId, scale } = admittedTruck();

    h.scales[scale].hold(0, 2, clear(0));
    expect(s.weighing.state(scale).sensors).toMatchObject({ lightEntry: 'green', lightExit: 'red', zeroOk: true, link: 'ok' });

    h.scales[scale].hold(36_000, 8, entryBlocked(36_000));
    expect(s.visits.get(visitId).status).toBe('at_gate');
    expect(s.weighing.captureBlockReason(scale)).toBe('beam_blocked');
    const refused = errorOf(() => s.weighing.capture(scale, visitId, null, DISPATCHER));
    expect(refused).toMatchObject({ code: 'conflict', details: { reason: 'beam_blocked', entryBeamBlocked: true } });
    expect(s.weighing.state(scale).sensors).toMatchObject({ entryBeamBlocked: true, lightEntry: 'red', lightExit: 'red' });
    expect(h.log.records.filter((r) => r.msg?.includes('auto capture held'))).toHaveLength(1);

    // Водитель доехал до конца платформы — луч свободен; вес устаивается заново (окно 3 с + 2 с) и
    // фиксируется сам. Сразу после того, как луч освободился, — ещё нет: машина только что сдвинулась.
    h.scales[scale].hold(36_000, 1, clear(36_000));
    expect(s.visits.get(visitId).status).toBe('at_gate');
    expect(s.weighing.captureBlockReason(scale)).toBe('not_stable');
    h.scales[scale].hold(36_000, 4, clear(36_000));
    const weighed = s.visits.get(visitId);
    expect(weighed.status).toBe('weigh_in');
    expect(weighed.weigh1Kg).toBe(36_000);
    expect(s.weighing.state(scale).sensors).toMatchObject({ lightEntry: 'red', lightExit: 'green', cellsKg: clear(36_000).cellsKg });

    h.scales[scale].hold(0, 2, clear(0));
    expect(s.visits.get(visitId).status).toBe('processing');
    expect(s.weighing.state(scale).sensors).toMatchObject({ lightEntry: 'green', lightExit: 'red' });
    expect(h.errors()).toEqual([]);
  });

  it('ноль пустой платформы: ±20 кг — в норме, иначе въезд красный', () => {
    h = createHarness();
    const s = h.services;
    h.scales.wb1.hold(60, 2, clear(60));
    expect(s.weighing.state('wb1').sensors).toMatchObject({ zeroOk: false, lightEntry: 'red' });
    h.scales.wb1.hold(20, 2, clear(20));
    expect(s.weighing.state('wb1').sensors).toMatchObject({ zeroOk: true, lightEntry: 'green' });
  });

  it('captureBlock: почему вес не записывается — в состоянии весов и в событиях SSE', () => {
    h = createHarness({ aiMode: 'auto' });
    const s = h.services;
    const events = scaleEvents();
    const { visitId, scale } = admittedTruck();
    const block = () => s.weighing.state(scale).captureBlock;

    h.scales[scale].hold(0, 2, clear(0));
    expect(block()).toBeNull(); // платформа пуста — записывать нечего

    h.scales[scale].hold(36_000, 1, entryBlocked(36_000));
    expect(block()).toBe('beam_blocked');
    expect(events.at(-1)!.captureBlock).toBe('beam_blocked'); // смена лучей — сразу на экран

    // Луч свободен, но вес ещё не устоялся: окно стабилизации — 3 с.
    h.scales[scale].hold(36_000, 0.5, clear(36_000));
    expect(block()).toBe('not_stable');

    h.scales[scale].hold(36_000, 6, clear(36_000));
    expect(s.visits.get(visitId).status).toBe('weigh_in');
    expect(block()).toBeNull(); // записан

    h.scales[scale].setOnline(false);
    expect(block()).toBe('offline');
    expect(events.at(-1)).toMatchObject({ online: false, captureBlock: 'offline', sensors: { link: 'lost' } });
    expect(h.errors()).toEqual([]);
  });

  it('колесо на краю дольше 20 с: тревога весовщику и подсказка водителю; проехал вперёд — тревога закрыта, вес записан', () => {
    h = createHarness({ aiMode: 'auto' });
    const s = h.services;
    const truck = admittedTruck();
    const wb = h.scales[truck.scale];

    // Обычный заезд перекрывает луч на секунду-две — тревоги нет и через 15 с.
    wb.hold(36_000, 15, entryBlocked(36_000));
    expect(openAlerts('platform_beam')).toEqual([]);

    wb.hold(36_000, 6, entryBlocked(36_000));
    const alert = openAlerts('platform_beam');
    expect(alert).toHaveLength(1);
    expect(alert[0]).toMatchObject({
      severity: 'warning',
      visitId: truck.visitId,
      plate: PLATE,
      params: { scaleId: truck.scale, beam: 'entry', kg: 36_000, blockedSec: 20, driverNotified: true },
    });
    const hint = notices(truck.driverId, 'platform_beam');
    expect(hint).toHaveLength(1);
    expect(hint[0]!.params).toEqual({ scaleId: truck.scale, beam: 'entry', move: 'forward' });

    // Стоит дальше — без повторов.
    wb.hold(36_000, 10, entryBlocked(36_000));
    expect(openAlerts('platform_beam')).toHaveLength(1);
    expect(notices(truck.driverId, 'platform_beam')).toHaveLength(1);
    expect(s.visits.get(truck.visitId).status).toBe('at_gate');

    wb.hold(36_000, 6, clear(36_000));
    expect(openAlerts('platform_beam')).toEqual([]);
    expect(s.alerts.listForVisit(truck.visitId).find((a) => a.type === 'platform_beam')?.status).toBe('resolved');
    expect(s.visits.get(truck.visitId)).toMatchObject({ status: 'weigh_in', weigh1Kg: 36_000 });
    expect(h.errors()).toEqual([]);
  });

  it('колесо на краю при втором взвешивании: луч освободился — записывается полная тара после нарастания нагрузки, а не заниженная', () => {
    h = createHarness({ aiMode: 'auto' });
    const s = h.services;
    const truck = admittedTruck(22_500);
    const TARE = 15_600;
    const LOW = 13_480; // колесо на краю: часть нагрузки на земле, вес устойчив — но не весь
    const GROSS = TARE + 22_500; // нетто совпадает с накладной (22 500 кг)
    const first = h.scales[truck.scale];
    first.hold(GROSS, 6, clear(GROSS));
    first.hold(0, 2, clear(0));
    expect(s.visits.get(truck.visitId).status).toBe('processing');
    const bridge = s.weighing.readyForSecondWeighing(truck.visitId, DISPATCHER).weighbridgeId as 'wb1' | 'wb2';
    const wb = h.scales[bridge];

    wb.hold(LOW, 25, entryBlocked(LOW));
    expect(s.visits.get(truck.visitId)).toMatchObject({ status: 'processing', weigh2Kg: null });
    expect(openAlerts('platform_beam')).toHaveLength(1);

    // Водитель проехал вперёд: луч свободен сразу, нагрузка нарастает плавно за 1,5 с.
    const steps = 15;
    const rampKg = (i: number) => {
      const t = i / steps;
      return Math.round(LOW + (TARE - LOW) * t * t * (3 - 2 * t));
    };
    for (let i = 1; i <= 3; i++) wb.hold(rampKg(i), 0.1, clear(rampKg(i)));
    expect(s.visits.get(truck.visitId).weigh2Kg).toBeNull(); // первые 0,3 с — ничего не записано
    for (let i = 4; i <= steps; i++) wb.hold(rampKg(i), 0.1, clear(rampKg(i)));
    wb.hold(TARE, 7, clear(TARE));

    const done = s.visits.get(truck.visitId);
    expect(done.weigh2Kg).toBe(TARE);
    expect(done).toMatchObject({ status: 'weigh_out', netKg: 22_500, verdict: 'ok' });
    expect(openAlerts('platform_beam')).toEqual([]);
    const types = s.alerts.listForVisit(truck.visitId).map((a) => a.type);
    expect(types).not.toContain('weight_discrepancy');
    expect(types).not.toContain('tare_anomaly');
    expect(h.errors()).toEqual([]);
  });

  it('луч выезда (передние колёса за краем): подсказка — сдать назад', () => {
    h = createHarness({ aiMode: 'auto' });
    const truck = admittedTruck();
    h.scales[truck.scale].hold(36_000, 21, { ...clear(36_000), exitBeamBlocked: true });
    expect(openAlerts('platform_beam')[0]?.params).toMatchObject({ beam: 'exit' });
    expect(notices(truck.driverId, 'platform_beam')[0]?.params).toMatchObject({ beam: 'exit', move: 'back' });
  });

  it('обрыв связи с весами: очередь — на другие весы с уведомлением водителям, тревога; связь вернулась — тревога закрыта', () => {
    h = createHarness({ aiMode: 'auto' });
    const s = h.services;
    const trucks = [
      admitted('+77015550011', '128ABZ02'),
      admitted('+77015550012', '905DKL02', '08:30'),
      admitted('+77015550013', '411MRT02', '09:00'),
      admitted('+77015550014', '762PNS02', '09:30'),
    ];
    const onWb1 = trucks.filter((t) => t.scale === 'wb1');
    expect(onWb1.length).toBeGreaterThanOrEqual(2);
    const [standing, ...waiting] = onWb1;

    // Первая машина очереди уже заезжает на весы №1 (вес ещё не устоялся).
    h.scales.wb1.hold(36_000, 1, clear(36_000));
    expect(s.weighing.state('wb1').visitId).toBe(standing!.visitId);

    h.scales.wb1.setOnline(false);
    expect(s.visits.get(standing!.visitId).weighbridgeId).toBe('wb1'); // стоит на платформе — остаётся
    for (const t of waiting) {
      expect(s.visits.get(t.visitId).weighbridgeId).toBe('wb2');
      expect(notices(t.driverId, 'scale_changed').map((n) => n.params)).toEqual([
        { weighbridgeId: 'wb2', previousId: 'wb1', reason: 'offline' },
      ]);
    }
    expect(notices(standing!.driverId, 'scale_changed')).toEqual([]);
    const offline = openAlerts('scale_offline');
    expect(offline).toHaveLength(1);
    expect(offline[0]).toMatchObject({
      severity: 'critical',
      visitId: standing!.visitId,
      params: { scaleId: 'wb1', toScaleId: 'wb2', rerouted: waiting.length, onPlatformPlate: standing!.plate },
    });
    expect(s.weighing.state('wb1')).toMatchObject({ online: false, captureBlock: 'offline' });
    // Экран весовой, открытый посреди сбоя, получает тревогу вместе с состоянием весов; чужим весам — не наша.
    expect(s.weighing.overview('wb1').alerts.map((a) => a.id)).toEqual([offline[0]!.id]);
    expect(s.weighing.overview('wb2').alerts).toEqual([]);

    // Новые машины — сразу на работающие весы.
    expect(admitted('+77015550015', '583TRK02', '10:00').scale).toBe('wb2');

    h.scales.wb1.setOnline(true);
    expect(openAlerts('scale_offline')).toEqual([]);
    expect(s.weighing.overview('wb1').alerts).toEqual([]);
    // Машина на платформе взвешивается, как только терминал снова отдаёт вес.
    h.scales.wb1.hold(36_000, 6, clear(36_000));
    expect(s.visits.get(standing!.visitId)).toMatchObject({ status: 'weigh_in', weighbridgeId: 'wb1' });
    expect(h.errors()).toEqual([]);
  });

  it('обрыв связи, когда вес машины на платформе уже записан: в тревоге её нет — ждать и вводить вручную нечего', () => {
    h = createHarness({ aiMode: 'auto' });
    const s = h.services;
    const truck = admittedTruck();
    h.scales[truck.scale].hold(36_000, 6, clear(36_000));
    expect(s.visits.get(truck.visitId).status).toBe('weigh_in');

    h.scales[truck.scale].setOnline(false);
    const offline = openAlerts('scale_offline');
    expect(offline).toHaveLength(1);
    expect(offline[0]).toMatchObject({ visitId: null, plate: null, params: { scaleId: truck.scale, onPlatformPlate: null } });
    expect(h.errors()).toEqual([]);
  });

  it('перезапуск сервера: «колесо на краю» с прошлого запуска закрывается, чужие тревоги не трогаются', () => {
    h = createHarness({ aiMode: 'auto' });
    const s = h.services;
    const params = { scaleId: 'wb1', beam: 'entry', kg: 31_000, blockedSec: 20, driverNotified: false };
    s.alerts.raise({ type: 'platform_beam', severity: 'warning', dedupeKey: 'platform_beam:wb1:vis_old', params });
    s.alerts.raise({ type: 'platform_beam', severity: 'warning', dedupeKey: 'platform_beam:wb10:vis_old', params: { ...params, scaleId: 'wb10' } });
    expect(openAlerts('platform_beam')).toHaveLength(2);

    s.weighing.stop();
    s.weighing.start();
    expect(openAlerts('platform_beam').map((a) => a.params.scaleId)).toEqual(['wb10']); // другая весовая — не наша
    expect(s.alerts.list('all').filter((a) => a.type === 'platform_beam' && a.status === 'resolved')).toHaveLength(1);
  });

  it('SSE: одинаковое состояние весов не рассылается 4 раза в секунду — только изменения и раз в 2 с', () => {
    h = createHarness();
    const events = scaleEvents();
    h.scales.wb1.hold(0, 10, clear(0));
    const idle = events.filter((e) => e.id === 'wb1');
    // 10 с пустой платформы: первое состояние и контрольная отправка раз в 2 с, а не ~40 событий.
    expect(idle.length).toBeGreaterThanOrEqual(4);
    expect(idle.length).toBeLessThanOrEqual(7);

    const before = events.length;
    h.scales.wb1.hold(36_000, 0.3, clear(36_000));
    expect(events.slice(before).some((e) => e.id === 'wb1' && e.kg === 36_000)).toBe(true); // изменение — сразу
  });

  it('терминал без датчиков платформы — sensors = null, автофиксация как раньше', () => {
    h = createHarness({ aiMode: 'auto' });
    const { visitId, scale } = admittedTruck();
    h.scales[scale].hold(36_000, 6);
    expect(h.services.weighing.state(scale).sensors).toBeNull();
    expect(h.services.visits.get(visitId).status).toBe('weigh_in');
  });
});
