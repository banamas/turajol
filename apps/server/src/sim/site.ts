/**
 * Физика территории завода для ВСЕХ визитов, включая живые с телефонов жюри:
 *   вызов → подъезд к КПП → камера → (охранник, если камера не уверена) → шлагбаум →
 *   весовая: заезд на платформу, автофиксация веса, талон, съезд → разгрузка/погрузка →
 *   «готово» → второе взвешивание → выезд.
 * Машины симулятора подъезжают к КПП сами. Живая машина (телефон жюри) встаёт на свою стоянку,
 * когда приехала, и едет к камере КПП, когда водитель ответил на вызов «Еду на КПП» (свайп или SMS «1»);
 * не ответил — стоит, вызов истекает, и ИИ вызывает снова (как настоящего водителя). Человек может
 * и сам «поднести» её к КПП (вебкамера, QR-пропуск, ручной ввод охраны) — дальше её ведёт симулятор.
 *
 * Состояние площадки сверяется со статусом визита: если диспетчер задержал, отпустил или
 * отменил рейс, машина продолжает с того места, которое следует из нового статуса.
 */
import type { PlateDecision, PlateReadDTO, VehicleType, VisitStatus } from '@tz/shared';
import { MINUTE, isFinalStatus, isOnSiteStatus, levenshtein, normalizePlate } from '@tz/shared';
import { axleLayoutFor, type CaptureQuality } from '../adapters';
import { plateReadsRepo } from '../db/repos';
import type { VisitRow } from '../db/types';
import { CALL_ACK_CAUSE, SIM_ACTOR } from '../services';
import { platformLoadKg, processingMinutes } from './cargo';
import { attempt, type SimContext } from './context';
import type { GateVehicle } from './hardware';
import { randomMinutes, weightedPick, type Rng } from './random';

/** Качество кадра на КПП: 85 % чистый номер, 10 % грязный, 5 % ночь/блик. */
const CAMERA_QUALITY: readonly (readonly [CaptureQuality, number])[] = [
  ['good', 0.85],
  ['dirty', 0.1],
  ['night', 0.05],
];
/** Охранник подтверждает неуверенное чтение «одним касанием» через 30–90 с. */
const GUARD_DELAY_MIN: readonly [number, number] = [0.5, 1.5];
/** Камера молчит (выключена на пульте) — охранник вводит номер руками. */
const READ_TIMEOUT_MS = 2 * MINUTE;
/** Машина, ждущая охранника, отъезжает к будке — полоса КПП свободна через 20 с. */
const PULL_ASIDE_MS = 20_000;
/** Машину без записи пускают, когда к весам едут меньше двух машин; иначе — снова через минуту. */
const WALK_IN_GAP_TRUCKS = 2;
const WALK_IN_RETRY_MS = MINUTE;
/** Чтение относится к машине у камеры, если номер почти совпал. */
const READ_MATCH_DISTANCE = 2;
/** Тип машины, которой нет ни в визите, ни в парке симулятора (как у машины без записи на КПП). */
const FALLBACK_VEHICLE_TYPE: VehicleType = 'tipper_trailer';
/** От стоянки до КПП по вызову, мин: водитель симулятора — 1–5 (заводит, выруливает), живой — 1–2. */
const TO_GATE_MIN_SIM: readonly [number, number] = [1, 5];
const TO_GATE_MIN_LIVE: readonly [number, number] = [1, 2];

export type SitePhase =
  | 'parked'
  | 'to_gate'
  | 'gate_queue'
  | 'at_camera'
  | 'awaiting_guard'
  | 'entering'
  | 'to_scale'
  | 'scale_queue'
  | 'on_platform'
  | 'ticket'
  | 'leaving_platform'
  | 'to_point'
  | 'processing'
  | 'to_exit'
  | 'held'
  | 'gone';

interface GateRead {
  readonly id: string;
  readonly decision: PlateDecision;
  readonly matchedVisitId: string | null;
}

/** Машина без записи: что везёт — нужно, если охранник оформляет её вручную. */
export interface WalkInCargo {
  readonly driverId: string;
  readonly phone: string;
  readonly driverName: string;
  readonly materialId: string;
  readonly supplierId: string;
  readonly waybillId: string;
}

export interface SiteTruck {
  readonly key: string;
  visitId: string | null;
  /** Госномер; у машины, появившейся по событию визита, заполняется при первой сверке. */
  plate: string;
  /** Машина симулятора (едет по вызову сама) или живой визит (едет, когда водитель ответил на вызов). */
  readonly simulatedDriver: boolean;
  /** Водитель ответил «Еду на КПП» на текущий вызов; вызов истёк или снят — ответа снова нет. */
  callAcked: boolean;
  readonly rng: Rng;
  phase: SitePhase;
  dueAt: number;
  scaleId: string | null;
  captured: boolean;
  /** Визит менялся извне — сверить фазу со статусом в следующем шаге. */
  dirty: boolean;
  quality: CaptureQuality;
  /** Готовое «плохое» распознавание вместо кадра камеры (сценарий «грязный номер»). */
  forcedRead: ForcedRead | null;
  presentedAt: number | null;
  read: GateRead | null;
  guardAt: number | null;
  /** Сколько ждать живого охранника, прежде чем «охрана симулятора» нажмёт сама. */
  guardPatienceMs: number | null;
  walkIn: WalkInCargo | null;
}

export interface ForcedRead {
  readonly raw: string;
  readonly confidence: number;
}

export interface WalkInOptions {
  readonly guardPatienceMs: number | null;
  readonly quality: CaptureQuality;
}

export class SiteFloor {
  private readonly trucks = new Map<string, SiteTruck>();
  private readonly byVisit = new Map<string, string>();
  private readonly lane: string[] = [];
  private cameraOccupant: string | null = null;
  private laneFreeAt = 0;
  private readonly platforms = new Map<string, string | null>();
  private walkInCounter = 0;
  private readonly pendingReads = new Map<string, { read: ForcedRead; guardPatienceMs: number | null }>();

  // ───────────────────────────── События ─────────────────────────────

  /**
   * Визит изменился. Машина появляется на площадке, когда она физически у завода: на стоянке
   * (приехала, вызвана) или уже за шлагбаумом. Живые визиты — так же, как машины симулятора.
   */
  onVisitChanged(
    visitId: string,
    status: VisitStatus,
    cause: string,
    isSimulated: () => boolean,
    rng: () => Rng,
  ): void {
    const key = this.byVisit.get(visitId);
    const known = key ? this.trucks.get(key) : undefined;
    if (known) {
      this.noteChange(known, status, cause);
      return;
    }
    if (key) return;
    const atPlant = status === 'arrived' || status === 'called';
    if (!isOnSiteStatus(status) && !atPlant) return;
    this.noteChange(this.add(visitId, isSimulated(), rng()), status, cause);
  }

  onWeighingCaptured(visitId: string): void {
    const truck = this.truckOfVisit(visitId);
    if (truck?.phase === 'on_platform') truck.captured = true;
  }

  /**
   * Распознавание на КПП: относится к машине у камеры, если номер почти совпал. Решение охраны по
   * уже известному чтению («Не пускать», «Пропустить») обновляет его у машины, которая ждёт у будки, —
   * иначе «охрана симулятора» действовала бы по устаревшему решению.
   */
  onPlateRead(read: PlateReadDTO): void {
    for (const truck of this.trucks.values()) {
      if (truck.read?.id === read.id) {
        truck.read = { id: read.id, decision: read.decision, matchedVisitId: read.matchedVisitId };
      }
    }
    const key = this.cameraOccupant;
    const truck = key ? this.trucks.get(key) : undefined;
    if (!truck || truck.read !== null) return;
    const near = Math.min(
      levenshtein(normalizePlate(read.plate), truck.plate),
      levenshtein(normalizePlate(read.raw), truck.plate),
    );
    if (near > READ_MATCH_DISTANCE) return;
    truck.read = { id: read.id, decision: read.decision, matchedVisitId: read.matchedVisitId };
  }

  /** Машина без записи подъезжает к КПП (сценарии, редкие «дикие» машины дня). */
  addWalkIn(plate: string, cargo: WalkInCargo, rng: Rng, options: WalkInOptions): void {
    this.walkInCounter += 1;
    const key = `walk_in:${plate}:${this.walkInCounter}`;
    const truck = this.newTruck(key, null, plate, true, rng);
    truck.walkIn = cargo;
    truck.quality = options.quality;
    truck.guardPatienceMs = options.guardPatienceMs;
    truck.phase = 'gate_queue';
    this.trucks.set(key, truck);
    this.lane.push(key);
  }

  /**
   * Следующее распознавание машины будет «грязным» (сценарий пульта). Со стоянки машина сразу едет
   * к камере; если она ещё в пути — распознавание сработает, когда её вызовут на КПП.
   */
  prepareDirtyRead(visitId: string, read: ForcedRead, guardPatienceMs: number | null): void {
    const truck = this.truckOfVisit(visitId);
    if (!truck) {
      this.pendingReads.set(visitId, { read, guardPatienceMs });
      return;
    }
    truck.forcedRead = read;
    truck.guardPatienceMs = guardPatienceMs;
    if (truck.phase === 'parked' || truck.phase === 'to_gate') {
      truck.phase = 'gate_queue';
      this.lane.push(truck.key);
    }
  }

  // ───────────────────────────── Запросы ─────────────────────────────

  phaseOf(visitId: string): SitePhase | null {
    return this.truckOfVisit(visitId)?.phase ?? null;
  }

  hasPlate(plate: string): boolean {
    for (const t of this.trucks.values()) if (t.plate === plate && t.phase !== 'gone') return true;
    return false;
  }

  /**
   * Кому достанется «колесо на краю» (сценарий пульта): машина, что стоит на весах, а вес ещё не
   * записан; иначе — та, что заедет на весы первой; на территории никого — null (первая заехавшая).
   */
  nextOnPlatform(ctx: SimContext): { visitId: string; plate: string; scaleId: string | null } | null {
    // Только машины симулятора: рейс жюри сценарии пульта не трогают.
    const trucks = [...this.trucks.values()].filter((t) => t.visitId !== null && t.plate !== '' && t.simulatedDriver);
    const standing = trucks.find((t) => t.phase === 'on_platform' && !t.captured && t.scaleId !== null);
    if (standing) return { visitId: standing.visitId!, plate: standing.plate, scaleId: standing.scaleId };
    const isHead = (t: SiteTruck) => {
      const scaleId = ctx.services.weighing.assignedScaleOf(t.visitId!);
      return scaleId !== null && ctx.services.weighing.state(scaleId).visitId === t.visitId;
    };
    const byDue = (a: SiteTruck, b: SiteTruck) => a.dueAt - b.dueAt || a.key.localeCompare(b.key);
    const byLane = (a: SiteTruck, b: SiteTruck) => this.lane.indexOf(a.key) - this.lane.indexOf(b.key);
    // Дальше от весов — машины у КПП (у камеры, затем по очереди полосы) и на разгрузке: они
    // заедут на весы позже, но жюри сразу видит, с кем это случится.
    const next =
      trucks.filter((t) => t.phase === 'scale_queue' && isHead(t)).sort(byDue)[0] ??
      trucks.filter((t) => t.phase === 'scale_queue').sort(byDue)[0] ??
      trucks.filter((t) => t.phase === 'to_scale').sort(byDue)[0] ??
      trucks.filter((t) => t.phase === 'entering').sort(byDue)[0] ??
      trucks.find((t) => t.phase === 'at_camera') ??
      trucks.filter((t) => t.phase === 'gate_queue').sort(byLane)[0] ??
      // Едет со стоянки по вызову — у весов через несколько минут, раньше любой машины с разгрузки.
      trucks.filter((t) => t.phase === 'to_gate').sort(byDue)[0] ??
      trucks.filter((t) => t.phase === 'processing' || t.phase === 'to_point').sort(byDue)[0];
    return next ? { visitId: next.visitId!, plate: next.plate, scaleId: null } : null;
  }

  /** Площадка пуста на весах: никто не стоит на платформе (для передачи прогрева живому демо). */
  occupiedPlatforms(): string[] {
    return [...this.platforms.entries()].filter(([, key]) => key !== null).map(([id]) => id);
  }

  // ───────────────────────────── Шаг ─────────────────────────────

  step(now: number, ctx: SimContext): void {
    this.feedCamera(now, ctx);
    for (const truck of [...this.trucks.values()]) {
      if (truck.dirty) this.reconcile(truck, now, ctx);
      for (let i = 0; i < 8 && truck.phase !== 'gone'; i++) {
        if (!this.advance(truck, now, ctx)) break;
      }
      if (truck.phase === 'gone') this.forget(truck);
    }
  }

  /** Перед передачей живому демо: машины, стоящие на платформе, съезжают (вес уже зафиксирован). */
  drainPlatforms(now: number, ctx: SimContext): void {
    for (const truck of this.trucks.values()) {
      if (truck.phase === 'on_platform' || truck.phase === 'ticket') {
        truck.dueAt = now;
        if (truck.phase === 'on_platform' && !truck.captured) continue;
        truck.phase = 'ticket';
        this.advance(truck, now, ctx);
        this.advance(truck, now, ctx);
      }
    }
  }

  private feedCamera(now: number, ctx: SimContext): void {
    if (this.cameraOccupant !== null || now < this.laneFreeAt) return;
    const key = this.lane.shift();
    const truck = key ? this.trucks.get(key) : undefined;
    if (!truck || truck.phase !== 'gate_queue') return;
    this.cameraOccupant = truck.key;
    truck.phase = 'at_camera';
    truck.presentedAt = now;
    truck.read = null;
    const vehicle = this.gateVehicle(truck, ctx);
    if (truck.forcedRead) ctx.hardware.ingestRead(truck.forcedRead.raw, truck.forcedRead.confidence, vehicle);
    else ctx.hardware.presentToCamera(vehicle, truck.quality);
  }

  /** Машина перед камерой: номер и тип (для кадра камеры — фото грузовика того же типа). */
  private gateVehicle(truck: SiteTruck, ctx: SimContext): GateVehicle {
    const visit = truck.visitId ? ctx.services.visits.find(truck.visitId) : null;
    const vehicleType = visit?.vehicleType ?? ctx.world.truckByPlate(truck.plate)?.vehicleType ?? FALLBACK_VEHICLE_TYPE;
    return { plate: truck.plate, vehicleType };
  }

  private advance(truck: SiteTruck, now: number, ctx: SimContext): boolean {
    switch (truck.phase) {
      case 'parked':
      case 'gate_queue':
      case 'held':
      case 'gone':
        return false;
      case 'to_gate':
        if (now < truck.dueAt) return false;
        truck.phase = 'gate_queue';
        this.lane.push(truck.key);
        return true;
      case 'at_camera':
        return this.atCamera(truck, now, ctx);
      case 'awaiting_guard':
        return this.awaitGuard(truck, now, ctx);
      case 'entering':
        if (now < truck.dueAt) return false;
        ctx.hardware.passage();
        return this.driveToScale(truck, now, ctx, 1, 2);
      case 'to_scale':
        if (now < truck.dueAt) return false;
        truck.phase = 'scale_queue';
        return true;
      case 'scale_queue':
        return this.mountPlatform(truck, now, ctx);
      case 'on_platform':
        if (!truck.captured) return false;
        truck.phase = 'ticket';
        truck.dueAt = now + Math.round(truck.rng.uniform(20, 50) * 1000);
        return true;
      case 'ticket':
        if (now < truck.dueAt) return false;
        if (truck.scaleId) ctx.hardware.platform(truck.scaleId)?.removeLoad();
        truck.phase = 'leaving_platform';
        return true;
      case 'leaving_platform':
        return this.leavePlatform(truck, now, ctx);
      case 'to_point':
        return this.reachPoint(truck, now, ctx);
      case 'processing':
        return this.finishProcessing(truck, now, ctx);
      case 'to_exit':
        return this.exit(truck, now, ctx);
    }
  }

  private atCamera(truck: SiteTruck, now: number, ctx: SimContext): boolean {
    const visit = truck.visitId ? ctx.services.visits.find(truck.visitId) : null;
    if (visit?.status === 'at_gate') return this.admitted(truck, now, ctx);
    if (truck.read && truck.read.decision !== 'auto_open') {
      truck.phase = 'awaiting_guard';
      truck.guardAt =
        now + (truck.guardPatienceMs ?? randomMinutes(truck.rng, GUARD_DELAY_MIN[0], GUARD_DELAY_MIN[1]));
      this.releaseCamera(now + PULL_ASIDE_MS);
      // Отъезжает к будке охраны — петля перед шлагбаумом свободна.
      ctx.hardware.vehicleLeftBarrier();
      return true;
    }
    if (truck.read === null && truck.presentedAt !== null && now - truck.presentedAt >= READ_TIMEOUT_MS) {
      // Камера молчит: охранник набирает номер вручную — тот же путь, что и кнопка на экране КПП.
      truck.presentedAt = now;
      attempt(ctx, 'manual plate entry', () =>
        ctx.services.gate.handleRead({
          gateId: ctx.hardware.gateId,
          cameraId: 'manual',
          raw: truck.plate,
          confidence: 1,
          source: 'manual',
          recognitionMs: null,
        }),
      );
      return true;
    }
    return false;
  }

  /** Охранник нажимает «Пропустить», если живой оператор не успел. Машину без записи оформляет. */
  private awaitGuard(truck: SiteTruck, now: number, ctx: SimContext): boolean {
    const visit = truck.visitId ? ctx.services.visits.find(truck.visitId) : null;
    if (visit?.status === 'at_gate') return this.admitted(truck, now, ctx);
    if (visit && isFinalStatus(visit.status)) {
      truck.phase = 'gone';
      return true;
    }
    if (truck.guardAt === null || !truck.read) return false;
    // Охрана ответила «Не пускать» — «охрана симулятора» не пускает машину за неё. Ответ приходит
    // событием (onPlateRead); перед тем как открыть самим, ещё раз сверяемся с журналом КПП.
    if (truck.read.decision === 'deny' || (now >= truck.guardAt && this.guardDenied(truck, ctx))) {
      return this.turnAway(truck, now);
    }
    if (now < truck.guardAt) return false;
    // Машину без записи пускают в просвет: записанные не должны ждать из-за неё (обещание водителям).
    if (truck.walkIn && !this.hasGapForWalkIn()) {
      truck.guardAt = now + WALK_IN_RETRY_MS;
      return false;
    }
    truck.guardAt = null;
    const gateId = ctx.hardware.gateId;
    const read = truck.read;
    const target = read.matchedVisitId ?? truck.visitId;
    const result = attempt(ctx, 'guard opens the gate', () =>
      ctx.services.gate.confirm(gateId, read.id, target, 'open', SIM_ACTOR),
    );
    const admittedId = result?.visit?.id ?? (truck.walkIn ? this.registerWalkIn(truck, ctx) : null);
    if (admittedId === null) {
      truck.phase = 'held';
      return true;
    }
    this.bindVisit(truck, admittedId);
    return this.admitted(truck, now, ctx);
  }

  /** Решение охраны по чтению — из журнала КПП. */
  private guardDenied(truck: SiteTruck, ctx: SimContext): boolean {
    const read = truck.read;
    if (!read) return false;
    const decision = plateReadsRepo.getById(ctx.services.ctx.db, read.id)?.decision ?? read.decision;
    return decision === 'deny';
  }

  /**
   * Охрана не пустила. Машина без записи разворачивается и уезжает. Машина с записью остаётся у будки
   * и ждёт решения людей: пустит охрана по номеру или пропуску — въедет, отменит диспетчер — уедет.
   */
  private turnAway(truck: SiteTruck, now: number): true {
    truck.guardAt = null;
    if (truck.visitId !== null) return true;
    if (this.cameraOccupant === truck.key) this.releaseCamera(now);
    this.removeFromLane(truck.key);
    truck.phase = 'gone';
    return true;
  }

  /** Просвет у весов: вызванные машины не подъезжают и у платформ меньше двух машин на первое взвешивание. */
  private hasGapForWalkIn(): boolean {
    let towardsScales = 0;
    for (const t of this.trucks.values()) {
      const bookedComing =
        t.walkIn === null && (t.phase === 'to_gate' || t.phase === 'gate_queue' || t.phase === 'at_camera');
      if (bookedComing) return false;
      if (t.phase === 'entering' || t.phase === 'to_scale' || t.phase === 'scale_queue') towardsScales += 1;
    }
    return towardsScales < WALK_IN_GAP_TRUCKS;
  }

  /** Охранник не смог пропустить по номеру — диспетчер оформляет машину без записи. */
  private registerWalkIn(truck: SiteTruck, ctx: SimContext): string | null {
    const cargo = truck.walkIn;
    if (!cargo) return null;
    const visit = attempt(ctx, 'register walk-in', () =>
      ctx.services.dispatch.create(
        {
          plate: truck.plate,
          phone: cargo.phone,
          driverName: cargo.driverName,
          materialId: cargo.materialId,
          supplierId: cargo.supplierId,
          waybillId: cargo.waybillId,
          slotStart: null,
          channel: 'walk_in',
        },
        SIM_ACTOR,
      ),
    );
    return visit?.id ?? null;
  }

  /** Въезд разрешён: машина у шлагбаума (вернулась от будки или стоит на петле) и вот-вот поедет. */
  private admitted(truck: SiteTruck, now: number, ctx: SimContext): true {
    ctx.hardware.vehicleAtBarrier();
    if (this.cameraOccupant === truck.key) this.releaseCamera(now + PULL_ASIDE_MS / 2);
    this.removeFromLane(truck.key);
    truck.phase = 'entering';
    truck.dueAt = now + Math.round(truck.rng.uniform(10, 20) * 1000);
    return true;
  }

  private driveToScale(truck: SiteTruck, now: number, ctx: SimContext, minMin: number, maxMin: number): true {
    truck.scaleId = truck.visitId ? ctx.services.weighing.assignedScaleOf(truck.visitId) : null;
    truck.phase = 'to_scale';
    truck.dueAt = now + randomMinutes(truck.rng, minMin, maxMin);
    return true;
  }

  /** Заезд на платформу: своя очередь у весов (по сервису весовой) и пустая платформа. */
  private mountPlatform(truck: SiteTruck, now: number, ctx: SimContext): boolean {
    if (!truck.visitId) return false;
    const scaleId = ctx.services.weighing.assignedScaleOf(truck.visitId) ?? truck.scaleId;
    if (scaleId === null) return false;
    truck.scaleId = scaleId;
    const platform = ctx.hardware.platform(scaleId);
    // Настоящий терминал на стенде: вес фиксирует оператор, машина ждёт смены статуса.
    if (!platform || (this.platforms.get(scaleId) ?? null) !== null) return false;
    // Весы без связи (на въезде красный) — водитель не заезжает; очередь сервис переведёт на другие.
    const scale = ctx.services.weighing.state(scaleId);
    if (!scale.online || scale.visitId !== truck.visitId) return false;
    const visit = ctx.services.visits.find(truck.visitId);
    if (!visit) return false;
    const step = visit.weigh1At === null ? 'first' : 'second';
    this.platforms.set(scaleId, truck.key);
    truck.phase = 'on_platform';
    truck.captured = false;
    truck.dueAt = now;
    const cargo = ctx.cargoOf(truck.visitId);
    // Сценарий «колесо на краю»: машина встаёт не целиком — до того, как нагрузка ляжет на платформу.
    ctx.faults.beforeMount(scaleId, truck.visitId, ctx.hardware, truck.simulatedDriver);
    // Гружёная машина — на привозе при первом взвешивании, на вывозе при втором.
    const laden = (step === 'first') === (cargo.direction === 'inbound');
    platform.placeLoad(platformLoadKg(cargo, step), axleLayoutFor(visit.vehicleType, laden));
    return true;
  }

  /** Съехал: платформа свободна, когда сервис весовой отметил выезд с неё. */
  private leavePlatform(truck: SiteTruck, now: number, ctx: SimContext): boolean {
    if (!truck.visitId || !truck.scaleId) return false;
    if (ctx.services.weighing.state(truck.scaleId).visitId === truck.visitId) return false;
    this.platforms.set(truck.scaleId, null);
    const visit = ctx.services.visits.find(truck.visitId);
    return this.continueAfter(truck, visit, now, ctx);
  }

  private reachPoint(truck: SiteTruck, now: number, ctx: SimContext): boolean {
    if (now < truck.dueAt || !truck.visitId) return false;
    const visit = ctx.services.visits.find(truck.visitId);
    if (!visit) return false;
    truck.phase = 'processing';
    truck.dueAt = now + Math.round(processingMinutes(visit.materialId, truck.rng) * MINUTE);
    return true;
  }

  private finishProcessing(truck: SiteTruck, now: number, ctx: SimContext): boolean {
    if (now < truck.dueAt || !truck.visitId) return false;
    const visitId = truck.visitId;
    const visit = ctx.services.visits.find(visitId);
    if (visit?.status !== 'processing') return false;
    if (visit.weighbridgeId === null)
      attempt(ctx, 'processing done', () => ctx.services.dispatch.processingDone(visitId, SIM_ACTOR));
    return this.driveToScale(truck, now, ctx, 2, 4);
  }

  private exit(truck: SiteTruck, now: number, ctx: SimContext): boolean {
    if (now < truck.dueAt || !truck.visitId) return false;
    const visitId = truck.visitId;
    if (ctx.services.visits.find(visitId)?.status === 'weigh_out') {
      attempt(ctx, 'exit', () => ctx.services.dispatch.completeExit(visitId, SIM_ACTOR));
    }
    truck.phase = 'gone';
    return true;
  }

  /** Куда дальше после платформы — по статусу визита. */
  private continueAfter(truck: SiteTruck, visit: VisitRow | null, now: number, ctx: SimContext): boolean {
    if (!visit || isFinalStatus(visit.status)) {
      truck.phase = 'gone';
      return true;
    }
    switch (visit.status) {
      case 'processing':
        if (visit.weighbridgeId !== null) return this.driveToScale(truck, now, ctx, 2, 4);
        truck.phase = 'to_point';
        truck.dueAt = now + randomMinutes(truck.rng, 2, 4);
        return true;
      case 'weigh_out':
        truck.phase = 'to_exit';
        truck.dueAt = now + randomMinutes(truck.rng, 1, 2);
        return true;
      case 'hold':
        truck.phase =
          visit.reweighRequestedAt !== null && visit.weighbridgeId !== null ? 'scale_queue' : 'held';
        return true;
      case 'at_gate':
        // Вес не зафиксировали (сбой автофиксации): снова в очередь к весам, оператор увидит машину.
        truck.phase = 'scale_queue';
        return false;
      default:
        truck.phase = 'held';
        return true;
    }
  }

  /**
   * Сверка с визитом после внешних действий: охрана пропустила по вебкамере, диспетчер задержал,
   * отпустил, отменил, оператор поставил на другие весы. Физика платформы доигрывается до конца.
   */
  private reconcile(truck: SiteTruck, now: number, ctx: SimContext): void {
    truck.dirty = false;
    if (!truck.visitId) return;
    const visit = ctx.services.visits.find(truck.visitId);
    if (!visit || isFinalStatus(visit.status)) {
      this.leaveSite(truck, ctx);
      return;
    }
    if (truck.plate === '') truck.plate = visit.plate;
    const onPlatform =
      truck.phase === 'on_platform' || truck.phase === 'ticket' || truck.phase === 'leaving_platform';
    if (onPlatform) return;
    const beforeGate = ['parked', 'to_gate', 'gate_queue', 'at_camera', 'awaiting_guard'].includes(
      truck.phase,
    );
    switch (visit.status) {
      case 'arrived':
        if (truck.phase === 'held') truck.phase = 'parked';
        return;
      case 'called': {
        // Водитель симулятора едет по вызову сам; живой — когда ответил «Еду на КПП». Не ответил —
        // машина стоит, вызов истекает (callExpiryMin, не меньше 3 реальных минут) и ИИ вызывает снова.
        if (truck.phase !== 'parked' || !(truck.simulatedDriver || truck.callAcked)) return;
        const [min, max] = truck.simulatedDriver ? TO_GATE_MIN_SIM : TO_GATE_MIN_LIVE;
        truck.phase = 'to_gate';
        truck.dueAt = now + randomMinutes(truck.rng, min, max);
        return;
      }
      case 'at_gate':
        if (beforeGate) this.admitted(truck, now, ctx);
        else if (truck.phase === 'held') truck.phase = 'scale_queue';
        return;
      case 'weigh_in':
        return;
      case 'processing':
        if (visit.weighbridgeId !== null && !['to_scale', 'scale_queue'].includes(truck.phase)) {
          this.driveToScale(truck, now, ctx, 1, 2);
        } else if (visit.weighbridgeId === null && !['to_point', 'processing'].includes(truck.phase)) {
          truck.phase = 'to_point';
          truck.dueAt = now + randomMinutes(truck.rng, 1, 3);
        }
        return;
      case 'weigh_out':
        if (truck.phase !== 'to_exit') {
          truck.phase = 'to_exit';
          truck.dueAt = now + randomMinutes(truck.rng, 1, 2);
        }
        return;
      case 'hold':
        if (visit.reweighRequestedAt !== null && visit.weighbridgeId !== null) {
          if (!['to_scale', 'scale_queue'].includes(truck.phase)) this.driveToScale(truck, now, ctx, 1, 2);
        } else if (!beforeGate) {
          truck.phase = 'held';
        }
        return;
      default:
        return;
    }
  }

  /** Сверить со статусом в следующем шаге; ответ на вызов относится только к текущему вызову. */
  private noteChange(truck: SiteTruck, status: VisitStatus, cause: string): void {
    truck.dirty = true;
    if (status !== 'called') truck.callAcked = false;
    else if (cause === CALL_ACK_CAUSE) truck.callAcked = true;
  }

  /** Рейс закрыт (выезд, отмена): если машина была на платформе — съезжает, у шлагбаума — уезжает. */
  private leaveSite(truck: SiteTruck, ctx: SimContext): void {
    if (truck.phase === 'at_camera') ctx.hardware.vehicleLeftBarrier();
    if (truck.scaleId && this.platforms.get(truck.scaleId) === truck.key) {
      ctx.hardware.platform(truck.scaleId)?.removeLoad();
      this.platforms.set(truck.scaleId, null);
    }
    truck.phase = 'gone';
  }

  private add(visitId: string, simulated: boolean, rng: Rng): SiteTruck {
    const truck = this.newTruck(visitId, visitId, '', simulated, rng);
    truck.dirty = true;
    // Машину жюри камера читает чисто: «номер прочитан — шлагбаум открыт» — то, что жюри пришло увидеть.
    // Грязный номер и ночной кадр показывают сценарии пульта на машинах симулятора.
    if (!simulated) truck.quality = 'good';
    const pending = this.pendingReads.get(visitId);
    if (pending) {
      this.pendingReads.delete(visitId);
      truck.forcedRead = pending.read;
      truck.guardPatienceMs = pending.guardPatienceMs;
    }
    this.trucks.set(visitId, truck);
    this.byVisit.set(visitId, visitId);
    return truck;
  }

  private newTruck(
    key: string,
    visitId: string | null,
    plate: string,
    simulated: boolean,
    rng: Rng,
  ): SiteTruck {
    return {
      key,
      visitId,
      plate,
      simulatedDriver: simulated,
      callAcked: false,
      rng,
      phase: 'parked',
      dueAt: 0,
      scaleId: null,
      captured: false,
      dirty: false,
      quality: weightedPick(rng, CAMERA_QUALITY),
      forcedRead: null,
      presentedAt: null,
      read: null,
      guardAt: null,
      guardPatienceMs: null,
      walkIn: null,
    };
  }

  private bindVisit(truck: SiteTruck, visitId: string): void {
    // Событие о созданном визите пришло раньше привязки и завело для него вторую машину — убираем её.
    const duplicate = this.trucks.get(visitId);
    if (duplicate && duplicate.key !== truck.key) this.trucks.delete(visitId);
    truck.visitId = visitId;
    this.byVisit.set(visitId, truck.key);
  }

  private truckOfVisit(visitId: string): SiteTruck | undefined {
    const key = this.byVisit.get(visitId);
    return key ? this.trucks.get(key) : undefined;
  }

  private releaseCamera(laneFreeAt: number): void {
    this.cameraOccupant = null;
    this.laneFreeAt = Math.max(this.laneFreeAt, laneFreeAt);
  }

  private removeFromLane(key: string): void {
    const idx = this.lane.indexOf(key);
    if (idx >= 0) this.lane.splice(idx, 1);
  }

  private forget(truck: SiteTruck): void {
    this.removeFromLane(truck.key);
    if (this.cameraOccupant === truck.key) this.cameraOccupant = null;
    this.trucks.delete(truck.key);
    if (truck.visitId) this.byVisit.delete(truck.visitId);
  }
}
