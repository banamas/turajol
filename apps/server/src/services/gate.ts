/**
 * КПП: распознанный номер → поиск записи (domain/plate-decision) → шлагбаум. Цель — ≤ 3 с от
 * распознавания до команды шлагбауму; задержка записывается в каждое распознавание.
 *   auto_open — точное совпадение, уверенная камера, окно действует → въезд без оператора;
 *   confirm   — похожий номер или не своё время → один тап оператора;
 *   manual    — номера нет среди ожидаемых → тревога и решение человека (машина без записи).
 * Источники: камеры (адаптеры), вебхук ANPR, браузерное OCR и ручной ввод, QR-пропуск.
 * К каждому распознаванию камеры сохраняется кадр (snapshots.ts); у ручного ввода и QR кадра нет.
 * Состояние КПП (стрела, датчики полосы, последнее распознавание) уходит событием SSE 'gate'
 * только при изменении.
 */
import type { GateStateDTO, PlateReadDTO, VisitDTO } from '@tz/shared';
import { formatPlate, isPreGateStatus, normalizePlate } from '@tz/shared';
import type { Barrier, CameraFrame, PlateCamera, PlateCameraRead, Unsubscribe } from '../adapters';
import { AppError, conflict, notFound } from '../core/errors';
import { newId } from '../core/ids';
import { toPlateReadDTO, pointName } from '../db/mappers';
import { driversRepo, materialsRepo, plateReadsRepo, pointsRepo, vehiclesRepo, visitsRepo, waybillsRepo } from '../db/repos';
import type { PlateReadRow, VisitRow } from '../db/types';
import { decidePlate, expectedAtGate, type ExpectedVisit, type PlateDecisionResult } from '../domain/plate-decision';
import { alertKey, type AlertService } from './alerts';
import type { Actor, ServiceContext } from './context';
import type { NotificationService } from './notifications';
import type { SettingsService } from './settings';
import { anprFrame, type AnprFrameInput } from './snapshot-image';
import type { SnapshotStore, StoredSnapshot } from './snapshots';
import type { VisitStore } from './visit-store';
import type { WeighingService } from './weighing';

export type ReadSource = 'camera' | 'webcam' | 'manual' | 'pass';

export interface PlateReadInput {
  gateId: string;
  cameraId: string;
  raw: string;
  confidence: number;
  source: ReadSource;
  /** От срабатывания камеры до результата, мс; null — неизвестно. */
  recognitionMs: number | null;
  /** Кадр камеры; нет — ручной ввод, QR-пропуск, браузерное OCR. */
  frame?: CameraFrame | null;
}

/** Вебхук ANPR-камеры: распознавание и (необязательно) кадр события. */
export interface AnprWebhookInput extends AnprFrameInput {
  cameraId: string;
  gateId?: string;
  plate: string;
  confidence: number;
}

export interface GateResult {
  read: PlateReadDTO;
  visit: VisitDTO | null;
}

export interface WalkInInput {
  gateId: string;
  plate: string;
  driverId: string;
  materialId: string;
  supplierId: string | null;
  waybillId: string | null;
  readId: string | null;
}

/** Сколько последних распознаваний показывать оператору КПП. */
const RECENT_READS = 20;
const QR_CAMERA_ID = 'qr';

export class GateService {
  private readonly unsubscribes: Unsubscribe[] = [];
  /** Результат обработки кадра камеры — чтобы вебхук ANPR вернул PlateReadDTO синхронно. */
  private readonly processed = new WeakMap<PlateCameraRead, PlateReadDTO>();
  /** Машина, для которой сейчас открыт шлагбаум (по КПП). */
  private readonly currentVisit = new Map<string, string>();
  /** Последнее разосланное состояние КПП (JSON) — одинаковое повторно не шлём. */
  private readonly lastPublished = new Map<string, string>();
  private gateNames: Map<string, GateStateDTO['name']> | null = null;

  constructor(
    private readonly ctx: ServiceContext,
    private readonly settings: SettingsService,
    private readonly visits: VisitStore,
    private readonly alerts: AlertService,
    private readonly notifications: NotificationService,
    private readonly weighing: WeighingService,
    private readonly barriers: ReadonlyMap<string, Barrier>,
    private readonly cameras: ReadonlyMap<string, PlateCamera>,
    private readonly snapshots: SnapshotStore,
  ) {
    ctx.bus.on('demo.reset', () => {
      this.currentVisit.clear();
      this.lastPublished.clear();
      this.pruneSnapshots();
    });
  }

  /** Подписка на камеры и шлагбаумы. */
  start(): void {
    for (const camera of this.cameras.values()) {
      this.unsubscribes.push(
        camera.onRead((read) => {
          const result = this.handleRead({
            gateId: read.gateId,
            cameraId: read.cameraId,
            raw: read.raw,
            confidence: read.confidence,
            source: 'camera',
            recognitionMs: read.recognitionMs,
            frame: read.frame,
          });
          this.processed.set(read, result.read);
        }),
      );
    }
    for (const barrier of this.barriers.values()) {
      this.unsubscribes.push(
        barrier.onStateChange((change) => {
          if (change.state === 'closed') this.currentVisit.delete(change.barrierId);
          this.publishState(change.barrierId);
        }),
        barrier.onSensorsChange(() => this.publishState(barrier.id)),
      );
    }
    this.pruneSnapshots();
  }

  stop(): void {
    for (const off of this.unsubscribes.splice(0)) off();
  }

  /** Вебхук ANPR-камеры: принять распознавание (и кадр) и вернуть результат обработки. */
  ingestAnpr(input: AnprWebhookInput): PlateReadDTO {
    const camera = this.cameras.get(input.cameraId);
    if (!camera) throw notFound('camera', input.cameraId);
    if (input.gateId !== undefined && input.gateId !== camera.gateId) {
      throw new AppError('validation', 'Camera belongs to another gate', { cameraId: camera.id, gateId: camera.gateId });
    }
    // Кадр проверяется до распознавания: битый снимок — ошибка интеграции, видна сразу.
    const frame = anprFrame(input);
    const read = camera.ingest({ plate: input.plate, confidence: input.confidence, frame });
    const dto = this.processed.get(read);
    if (!dto) throw new AppError('internal', 'Plate read was not processed', { cameraId: camera.id });
    return dto;
  }

  /** Камера-вебхук сообщает, что жива: иначе ночью без машин она числилась бы отключённой. */
  heartbeat(cameraId: string): void {
    const camera = this.cameras.get(cameraId);
    if (!camera) throw notFound('camera', cameraId);
    if (hasHeartbeat(camera)) camera.heartbeat();
  }

  /** Распознавание от любого источника. expectedOnly — сравнивать только с этим визитом (QR-пропуск). */
  handleRead(input: PlateReadInput, expectedOnly: VisitRow | null = null): GateResult {
    this.requireGate(input.gateId);
    const readId = newId('pr');
    const snapshot = this.snapshots.persist(readId, input.frame ?? null);
    try {
      return this.recordRead(readId, input, snapshot, expectedOnly);
    } catch (err) {
      if (input.frame?.kind === 'image') this.snapshots.remove(readId);
      throw err;
    }
  }

  private recordRead(
    readId: string,
    input: PlateReadInput,
    snapshot: PlateReadDTO['snapshot'],
    expectedOnly: VisitRow | null,
  ): GateResult {
    const startedReal = this.ctx.realNow();
    const now = this.ctx.clock.now();
    const settings = this.settings.get();
    const active = visitsRepo.listActive(this.ctx.db);
    const expected = (expectedOnly ? [expectedOnly] : active.filter((v) => isPreGateStatus(v.status))).map(toExpected);
    const decision = decidePlate(
      {
        raw: input.raw,
        confidence: input.confidence,
        now,
        expected,
        onSitePlates: active.filter((v) => !isPreGateStatus(v.status)).map((v) => v.plate),
        earlyToleranceMin: settings.earlyToleranceMin,
        graceMin: settings.graceMin,
      },
      this.ctx.params.plates,
    );
    return this.ctx.uow.run(() => {
      const admitted =
        decision.decision === 'auto_open' && decision.visitId !== null
          ? this.admit(decision.visitId, input.gateId, { kind: 'gate' }, 'auto_open')
          : null;
      // Задержка — от кадра до команды шлагбауму (команда уходит сразу после коммита).
      const latencyMs = this.ctx.realNow() - startedReal + (input.recognitionMs ?? 0);
      const read = plateReadsRepo.insert(this.ctx.db, {
        id: readId,
        at: now,
        cameraId: input.cameraId,
        gateId: input.gateId,
        source: input.source,
        plate: decision.plate,
        raw: input.raw,
        confidence: input.confidence,
        matchedVisitId: decision.visitId,
        matchedPlate: decision.matchedPlate,
        distance: decision.editDistance,
        decision: decision.decision,
        reason: decision.reason,
        latencyMs,
        snapshot,
      });
      this.raiseReadAlerts(read, decision);
      this.publishRead(read);
      this.ctx.uow.afterCommit(() => this.ctx.bus.emit('plate.read', { readId: read.id, gateId: input.gateId }));
      return { read: toPlateReadDTO(read), visit: admitted ? this.visits.dto(admitted.id) : null };
    });
  }

  /** Оператор КПП: пропустить (найденную или указанную машину) или отказать. */
  confirm(gateId: string, readId: string, visitId: string | null, action: 'open' | 'deny', actor: Actor): GateResult {
    const read = plateReadsRepo.getById(this.ctx.db, readId);
    if (!read || read.gateId !== gateId) throw notFound('plate read', readId);
    return this.ctx.uow.run(() => {
      // Охрана решила по распознаванию — «камера не уверена» больше не требует решения.
      this.resolveReadAlert(read);
      if (action === 'deny') {
        const denied = plateReadsRepo.update(this.ctx.db, readId, { decision: 'deny', reason: 'denied' });
        this.publishRead(denied);
        return { read: toPlateReadDTO(denied), visit: null };
      }
      const target = visitId ?? read.matchedVisitId;
      const visit = target
        ? (this.admittedHere(target, gateId) ?? this.admit(target, gateId, actor, 'operator'))
        : this.admitUnbookedByPlate(gateId, read, actor);
      const updated = plateReadsRepo.update(this.ctx.db, readId, {
        decision: 'manual',
        reason: 'operator_open',
        matchedVisitId: visit.id,
        matchedPlate: visit.plate,
      });
      this.publishRead(updated);
      this.alerts.resolveByKey(alertKey('unknown_plate', read.plate));
      return { read: toPlateReadDTO(updated), visit: this.visits.dto(visit.id) };
    });
  }

  /** QR-пропуск водителя — запасной путь, если камера не прочитала номер. */
  pass(gateId: string, passCode: string): GateResult {
    const visit = visitsRepo.getByPassCode(this.ctx.db, passCode.trim().toUpperCase());
    if (!visit) throw notFound('pass code');
    if (!isPreGateStatus(visit.status)) throw conflict('This pass has already been used', { status: visit.status });
    return this.handleRead(
      { gateId, cameraId: QR_CAMERA_ID, raw: visit.plate, confidence: 1, source: 'pass', recognitionMs: null },
      visit,
    );
  }

  /** Ручное управление шлагбаумом (кнопка оператора). Команда уходит сразу, ответ — без ожидания хода стрелы. */
  barrier(gateId: string, action: 'open' | 'close'): GateStateDTO {
    const barrier = this.requireGate(gateId);
    const command = action === 'open' ? barrier.open() : barrier.close();
    command.catch((err: unknown) => this.ctx.log.error({ err, gateId, action }, 'barrier command failed'));
    return this.state(gateId);
  }

  state(gateId: string): GateStateDTO {
    const barrier = this.requireGate(gateId);
    const last = plateReadsRepo.latestForGate(this.ctx.db, gateId);
    return {
      gateId,
      name: this.nameOf(gateId),
      barrier: barrier.state(),
      lastRead: last ? toPlateReadDTO(last) : null,
      currentVisitId: this.currentVisit.get(gateId) ?? null,
      sensors: barrier.sensors(),
    };
  }

  /** Снимок камеры для маршрута GET /api/snapshots/:readId.jpg; null — нет такого. */
  snapshotFile(readId: string): StoredSnapshot | null {
    return this.snapshots.read(readId);
  }

  /** Убрать снимки распознаваний, которых больше нет, и старше срока хранения (по времени файлов). */
  pruneSnapshots(): void {
    try {
      const removed = this.snapshots.prune((id) => plateReadsRepo.getById(this.ctx.db, id) !== null, Date.now());
      if (removed > 0) this.ctx.log.info({ removed }, 'camera snapshots pruned');
    } catch (err) {
      this.ctx.log.error({ err }, 'camera snapshot pruning failed');
    }
  }

  states(): GateStateDTO[] {
    return [...this.barriers.keys()].map((id) => this.state(id));
  }

  /** Экран КПП: состояние, кого ждём (вызванные первыми), последние распознавания. */
  overview(gateId: string): { state: GateStateDTO; expected: VisitDTO[]; recentReads: PlateReadDTO[] } {
    const now = this.ctx.clock.now();
    const positions = this.visits.positions();
    const preGate = visitsRepo.listActive(this.ctx.db).filter((v) => isPreGateStatus(v.status));
    const expectedIds = new Set(expectedAtGate(preGate.map(toExpected), now, this.ctx.params.plates).map((e) => e.visitId));
    const rank = (v: VisitRow) => positions.get(v.id) ?? Number.MAX_SAFE_INTEGER;
    const expected = preGate
      .filter((v) => expectedIds.has(v.id))
      .sort((a, b) => rank(a) - rank(b) || (a.slotStart ?? 0) - (b.slotStart ?? 0) || a.seq - b.seq)
      .slice(0, 30);
    const reads = plateReadsRepo.list(this.ctx.db, { gateId, limit: RECENT_READS }).map(toPlateReadDTO);
    return { state: this.state(gateId), expected: this.visits.dtos(expected), recentReads: reads };
  }

  /**
   * Машина без записи: создаётся сразу на КПП (channel = walk_in) и обслуживается в свободные окна —
   * записанных не обгоняет (обещание водителям).
   */
  admitWalkIn(input: WalkInInput, actor: Actor): VisitRow {
    return this.ctx.uow.run(() => {
      const material = materialsRepo.getById(this.ctx.db, input.materialId);
      if (!material) throw new AppError('validation', `Unknown material ${input.materialId}`);
      const plate = normalizePlate(input.plate);
      const active = visitsRepo.findActiveByPlate(this.ctx.db, plate);
      if (active) throw conflict('This truck already has an active visit', { visitId: active.id });
      const vehicle = vehiclesRepo.get(this.ctx.db, plate);
      const driver = driversRepo.getById(this.ctx.db, input.driverId);
      if (!driver) throw notFound('driver', input.driverId);
      const now = this.ctx.clock.now();
      const bridge = this.weighing.leastLoadedBridge({});
      const waybill = input.waybillId
        ? waybillsRepo.getById(this.ctx.db, input.waybillId)
        : waybillsRepo.findOpenByPlate(this.ctx.db, plate);
      const usableWaybill = waybill && waybill.materialId === material.id && waybill.visitId === null ? waybill : null;
      const visitId = newId('vis');
      const visit = this.visits.create(
        {
          id: visitId,
          status: 'at_gate',
          direction: material.direction,
          channel: 'walk_in',
          simulated: driver.simulated,
          plate,
          vehicleType: vehicle?.type ?? 'tipper_trailer',
          driverId: driver.id,
          materialId: material.id,
          supplierId: input.supplierId ?? usableWaybill?.supplierId ?? null,
          waybillId: usableWaybill?.id ?? null,
          slotStart: null,
          slotEnd: null,
          originalSlotStart: null,
          bookedAt: now,
          gateInAt: now,
          weighbridgeId: bridge,
          pointId: input.gateId,
        },
        { actor, cause: 'walk_in', data: { channel: 'walk_in', readId: input.readId } },
      );
      if (usableWaybill) waybillsRepo.update(this.ctx.db, usableWaybill.id, { visitId, status: 'in_transit' });
      // Оформили по распознаванию камеры — его тревога решена (номер мог быть прочитан с ошибкой).
      const read = input.readId ? plateReadsRepo.getById(this.ctx.db, input.readId) : null;
      if (read) this.resolveReadAlert(read);
      this.openFor(input.gateId, visit);
      return visit;
    });
  }

  // ───────────────────────────── Внутреннее ─────────────────────────────

  /**
   * Машину уже впустили на этом КПП (охрана оформила её без записи — шлагбаум открылся сразу):
   * повторное «Пропустить» по тому же распознаванию только связывает его с визитом.
   */
  private admittedHere(visitId: string, gateId: string): VisitRow | null {
    const visit = this.visits.get(visitId);
    return visit.status === 'at_gate' && visit.pointId === gateId ? visit : null;
  }

  private admit(visitId: string, gateId: string, actor: Actor, cause: string): VisitRow {
    const visit = this.visits.get(visitId);
    if (!isPreGateStatus(visit.status)) {
      throw conflict('The truck is already on site or closed', { visitId, status: visit.status });
    }
    const bridge = this.weighing.leastLoadedBridge({});
    const row = this.visits.transition(
      visitId,
      'at_gate',
      { gateInAt: this.ctx.clock.now(), weighbridgeId: bridge, pointId: gateId },
      { actor, cause: 'gate_in', data: { gateId, decision: cause, weighbridgeId: bridge } },
    );
    this.openFor(gateId, row);
    return row;
  }

  /** Неизвестный номер, оператор пропускает: машина без записи, если по номеру понятно, кто и что везёт. */
  private admitUnbookedByPlate(gateId: string, read: PlateReadRow, actor: Actor): VisitRow {
    const plate = normalizePlate(read.plate);
    const vehicle = vehiclesRepo.get(this.ctx.db, plate);
    const waybill = waybillsRepo.findOpenByPlate(this.ctx.db, plate);
    const lastVisit = visitsRepo.listByDriver(this.ctx.db, vehicle?.driverId ?? '', { limit: 1 })[0];
    const driverId = vehicle?.driverId ?? waybill?.driverId ?? null;
    const materialId = waybill?.materialId ?? lastVisit?.materialId ?? null;
    if (driverId === null || materialId === null) {
      throw new AppError('validation', 'Unknown truck: register it as a walk-in from the dispatcher screen', {
        plate: formatPlate(plate),
      });
    }
    return this.admitWalkIn(
      {
        gateId,
        plate,
        driverId,
        materialId,
        supplierId: waybill?.supplierId ?? lastVisit?.supplierId ?? null,
        waybillId: waybill?.id ?? null,
        readId: read.id,
      },
      actor,
    );
  }

  /** Въезд разрешён: водителю «номер распознан ✓», после коммита — команда шлагбауму. */
  private openFor(gateId: string, visit: VisitRow): void {
    this.currentVisit.set(gateId, visit.id);
    this.alerts.resolveByKey(alertKey('unknown_plate', visit.plate));
    // Машина проехала КПП — сомнения камеры в её номере больше не требуют решения.
    this.alerts.resolveByKey(alertKey('low_confidence_read', `${gateId}:${visit.plate}`));
    this.alerts.resolveForVisit('low_confidence_read', visit.id);
    this.notifications.notify(visit.driverId, visit.id, 'gate_passed', {
      plate: formatPlate(visit.plate),
      gateId,
      weighbridgeId: visit.weighbridgeId,
    });
    const barrier = this.requireGate(gateId);
    this.ctx.uow.afterCommit(() => {
      barrier.open().catch((err: unknown) => this.ctx.log.error({ err, gateId, visitId: visit.id }, 'barrier did not open'));
      this.publishState(gateId);
    });
  }

  private resolveReadAlert(read: PlateReadRow): void {
    this.alerts.resolveByKey(alertKey('low_confidence_read', `${read.gateId}:${read.plate}`));
  }

  private raiseReadAlerts(read: PlateReadRow, d: PlateDecisionResult): void {
    if (d.decision !== 'manual') return;
    if (d.reason === 'no_booking') {
      this.alerts.raise({
        type: 'unknown_plate',
        severity: 'warning',
        plate: read.plate,
        dedupeKey: alertKey('unknown_plate', read.plate),
        params: { readId: read.id, gateId: read.gateId, raw: read.raw, confidence: read.confidence },
      });
    } else if (d.reason === 'low_confidence' || d.reason === 'ambiguous') {
      this.alerts.raise({
        type: 'low_confidence_read',
        severity: 'info',
        plate: read.plate,
        visitId: d.visitId,
        dedupeKey: alertKey('low_confidence_read', `${read.gateId}:${read.plate}`),
        params: { readId: read.id, gateId: read.gateId, raw: read.raw, confidence: read.confidence, reason: d.reason },
      });
    }
  }

  private publishRead(read: PlateReadRow): void {
    const dto = toPlateReadDTO(read);
    this.ctx.uow.afterCommit(() => {
      this.ctx.bus.publish('plate_read', dto);
      this.publishState(read.gateId);
    });
  }

  /** SSE 'gate' — только если состояние КПП изменилось (стрела и датчики сообщают одно событие дважды). */
  private publishState(gateId: string): void {
    const state = this.state(gateId);
    const key = JSON.stringify(state);
    if (this.lastPublished.get(gateId) === key) return;
    this.lastPublished.set(gateId, key);
    this.ctx.bus.publish('gate', state);
  }

  private requireGate(gateId: string): Barrier {
    const barrier = this.barriers.get(gateId);
    if (!barrier) throw notFound('gate', gateId);
    return barrier;
  }

  private nameOf(gateId: string): GateStateDTO['name'] {
    if (this.gateNames === null) {
      this.gateNames = new Map(pointsRepo.listByKind(this.ctx.db, 'gate').map((p) => [p.id, pointName(p)]));
    }
    return this.gateNames.get(gateId) ?? { ru: gateId, kk: gateId, en: gateId };
  }
}

/** Сигнал «жив» есть только у камер, присылающих результаты сами (HTTP ANPR). */
function hasHeartbeat(camera: PlateCamera): camera is PlateCamera & { heartbeat(): void } {
  return 'heartbeat' in camera && typeof camera.heartbeat === 'function';
}

function toExpected(v: VisitRow): ExpectedVisit {
  return {
    visitId: v.id,
    plate: v.plate,
    status: v.status,
    slotStart: v.slotStart,
    slotEnd: v.slotEnd,
    standby: v.standby,
  };
}
