/**
 * Превращение плана истории в строки таблиц: визиты, журнал, взвешивания, распознавания номеров,
 * накладные, тревоги, решения ИИ и движения склада по рейсам.
 */
import { HOUR, MINUTE, frontPhotoFor, toLocalParts, type CameraSnapshotDTO, type EtaSource, type VehicleType } from '@tz/shared';
import type {
  NewAiDecisionRow,
  NewAlertRow,
  NewPlateReadRow,
  NewStockMovementRow,
  NewVisitEventRow,
  NewVisitRow,
  NewWaybillRow,
  NewWeighingRow,
} from '../../types';
import type { FleetMember } from '../fleet';
import { UniqueGen, type Rng } from '../random';
import { GATE_CAMERA_ID, GATE_ID, STAFF, WEIGHBRIDGE_IDS } from '../world';
import { buildEventDrafts, type ScalePair } from './events';
import { SLOT_MS, type ServedTimeline, type VisitPlan } from './plan';
import type { CusumAlarm } from './stats';
import type { VisitWeights } from './weights';

export interface HistoryRows {
  visits: NewVisitRow[];
  events: NewVisitEventRow[];
  weighings: NewWeighingRow[];
  plateReads: NewPlateReadRow[];
  waybills: NewWaybillRow[];
  alerts: NewAlertRow[];
  aiDecisions: NewAiDecisionRow[];
  stockMovements: NewStockMovementRow[];
}

/** Визит истории с назначенным водителем. */
export type AssignedPlan = VisitPlan & { member: FleetMember };

export function isAssigned(plan: VisitPlan): plan is AssignedPlan {
  return plan.member !== null;
}

/** Визит истории, готовый к записи: порядковый номер и веса (у обслуженных). */
export interface HistoryVisit {
  plan: AssignedPlan;
  weights: VisitWeights | undefined;
  seq: number;
}

/** Без 0/O, 1/I/L — как в core/ids: код пропуска диктуют по телефону. */
const PASS_ALPHABET = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';
const DISPATCHER_ID = STAFF.find((s) => s.role === 'dispatcher')?.id ?? 'dispatcher';
/** Напоминания и за сколько до окна они уходят. */
const REMINDERS: readonly (readonly [string, number])[] = [
  ['T12h', 12 * HOUR],
  ['T2h', 2 * HOUR],
  ['T30m', 30 * MINUTE],
];
/** Похожие символы, которые путает распознавание, — для «нечётких» прочтений номера. */
const OCR_CONFUSIONS: Readonly<Record<string, string>> = {
  '0': 'O',
  '8': 'B',
  '5': 'S',
  '2': 'Z',
  '6': 'G',
  B: '8',
  S: '5',
  Z: '2',
  G: '6',
};

/** Все моменты — целые секунды (контракт требует целые мс). */
const minutes = (m: number) => Math.round((m * MINUTE) / 1000) * 1000;
const round3 = (x: number) => Math.round(x * 1000) / 1000;

/** Детерминированные id и номера документов истории. */
class HistoryIds {
  private readonly gens = new Map<string, UniqueGen>();
  readonly pass: UniqueGen;
  private paperSeq = 4_512;
  private ettnSeq = 120_334;

  constructor(private readonly rng: Rng) {
    this.pass = new UniqueGen(() => `TZ-${rng.string(4, PASS_ALPHABET)}-${rng.string(4, PASS_ALPHABET)}`);
  }

  next(prefix: string): string {
    let gen = this.gens.get(prefix);
    if (!gen) {
      gen = new UniqueGen(() => `${prefix}_${this.rng.string(12)}`);
      this.gens.set(prefix, gen);
    }
    return gen.next();
  }

  waybillNumber(kind: 'paper' | 'ettn'): string {
    if (kind === 'ettn') return `ЭТТН-${String(this.ettnSeq++).padStart(9, '0')}`;
    return `ТТН-${String(this.paperSeq++).padStart(6, '0')}`;
  }
}

export class HistoryRowBuilder {
  readonly rows: HistoryRows = {
    visits: [],
    events: [],
    weighings: [],
    plateReads: [],
    waybills: [],
    alerts: [],
    aiDecisions: [],
    stockMovements: [],
  };
  private readonly ids: HistoryIds;

  /** utcOffsetMin — пояс завода: ночные кадры камеры (20:00–06:00) снимаются в ИК-режиме. */
  constructor(
    private readonly rng: Rng,
    private readonly utcOffsetMin: number,
  ) {
    this.ids = new HistoryIds(rng);
  }

  /** Детерминированный id для строк, которые собираются вне конструктора визита. */
  newId(prefix: string): string {
    return this.ids.next(prefix);
  }

  addVisit({ plan, weights, seq }: HistoryVisit): void {
    const visitId = this.ids.next('vis');
    const scales: ScalePair = [this.rng.pick(WEIGHBRIDGE_IDS), this.rng.pick(WEIGHBRIDGE_IDS)];
    const waybillId = plan.served && weights ? this.addWaybill(plan, plan.served, weights, visitId) : null;

    this.rows.visits.push(this.visitRow(plan, weights, { visitId, seq, waybillId, scale: scales[0] }));
    for (const e of buildEventDrafts(plan, weights, scales)) {
      this.rows.events.push({ id: this.ids.next('vev'), visitId, ...e });
    }
    if (plan.served && weights) {
      this.addWeighings(plan.served, weights, visitId, scales);
      this.addPlateRead(plan, plan.served, visitId);
      this.addStockMovement(plan, plan.served, weights, visitId);
      if (weights.verdict !== 'ok') this.addWeightAlert(plan, plan.served, weights, visitId);
    }
    if (plan.noShowAt !== null) this.addNoShow(plan, plan.noShowAt, visitId);
  }

  /** Тревога CUSUM, если она сработала в истории (разобрана диспетчером). */
  addSupplierBiasAlert(alarm: CusumAlarm): void {
    const ackAt = alarm.at + minutes(this.rng.between(3, 15));
    this.rows.alerts.push({
      id: this.ids.next('al'),
      at: alarm.at,
      type: 'supplier_bias',
      severity: 'warning',
      status: 'resolved',
      visitId: null,
      plate: null,
      materialId: alarm.materialId,
      supplierId: alarm.supplierId,
      params: { shiftPct: Math.round(alarm.shift * 10_000) / 100, trips: alarm.trips },
      dedupeKey: `supplier_bias:${alarm.supplierId}:${alarm.materialId}`,
      ackBy: DISPATCHER_ID,
      ackAt,
      resolvedAt: ackAt + minutes(30),
    });
  }

  private visitRow(
    plan: AssignedPlan,
    weights: VisitWeights | undefined,
    ref: { visitId: string; seq: number; waybillId: string | null; scale: string },
  ): NewVisitRow {
    const { member } = plan;
    const s = plan.served;
    const finalAt = s?.gateOutAt ?? plan.cancelledAt ?? plan.noShowAt ?? plan.bookedAt;
    const lateMin = s && plan.slotStart !== null ? Math.round((s.arrivedAt - plan.slotStart) / MINUTE) : null;
    return {
      id: ref.visitId,
      seq: ref.seq,
      status: s ? 'completed' : plan.cancelledAt !== null ? 'cancelled' : 'no_show',
      direction: plan.material.direction,
      channel: plan.channel,
      simulated: member.driver.simulated,
      plate: member.vehicle.plate,
      vehicleType: member.vehicle.type,
      driverId: member.driver.id,
      materialId: plan.material.id,
      supplierId: plan.supplier.id,
      waybillId: ref.waybillId,
      slotStart: plan.slotStart,
      slotEnd: plan.slotStart === null ? null : plan.slotStart + SLOT_MS,
      originalSlotStart: plan.slotStart,
      priority: 0,
      priorityReasons: [],
      etaSource: etaSourceFor(plan),
      // Часть опоздавших честно предупредила — это видно в журнале и в рейтинге водителя.
      delayReportedMin: plan.arrival === 'late' && this.rng.chance(0.4) ? lateMin : null,
      standby: plan.arrival === 'late',
      holdReason: weights?.verdict === 'critical' ? 'weight_discrepancy' : null,
      weighbridgeId: s ? ref.scale : null,
      pointId: s ? plan.material.pointId : null,
      callCount: s && s.calledAt !== null ? 1 : 0,
      bookedAt: plan.bookedAt,
      confirmedAt: plan.confirmedAt,
      departedAt: s?.departedAt ?? null,
      arrivedAt: s?.arrivedAt ?? null,
      calledAt: s?.calledAt ?? null,
      gateInAt: s?.gateInAt ?? null,
      weigh1At: s?.weigh1At ?? null,
      weigh1Kg: weights?.firstKg ?? null,
      processingAt: s?.processingAt ?? null,
      weigh2At: s?.weigh2At ?? null,
      weigh2Kg: weights?.secondKg ?? null,
      netKg: weights?.netKg ?? null,
      diffKg: weights?.diffKg ?? null,
      diffPct: weights?.diffPct ?? null,
      toleranceKg: weights?.toleranceKg ?? null,
      verdict: weights?.verdict ?? null,
      gateOutAt: s?.gateOutAt ?? null,
      cancelledAt: plan.cancelledAt,
      cancelReason: plan.cancelledAt !== null ? 'driver' : null,
      passCode: this.ids.pass.next(),
      remindersSent: remindersFor(plan),
      createdAt: plan.bookedAt,
      updatedAt: finalAt,
    };
  }

  private addWeighings(s: ServedTimeline, w: VisitWeights, visitId: string, scales: ScalePair): void {
    const base = { visitId, stable: true, manual: false, operator: 'auto' };
    this.rows.weighings.push({
      ...base,
      id: this.ids.next('wg'),
      scaleId: scales[0],
      at: s.weigh1At,
      kg: w.firstKg,
      seq: 1,
    });
    this.rows.weighings.push({
      ...base,
      id: this.ids.next('wg'),
      scaleId: scales[1],
      at: s.weigh2At,
      kg: w.secondKg,
      seq: 2,
    });
    if (w.verdict === 'critical') {
      // Контрольное взвешивание на другой весовой подтвердило результат.
      const other = scales[1] === WEIGHBRIDGE_IDS[0] ? WEIGHBRIDGE_IDS[1] : WEIGHBRIDGE_IDS[0];
      this.rows.weighings.push({
        ...base,
        id: this.ids.next('wg'),
        scaleId: other,
        at: s.weigh2At + minutes(this.rng.between(6, 10)),
        kg: w.secondKg + (this.rng.chance(0.5) ? 20 : -20),
        seq: 3,
        operator: 'staff_scale',
      });
    }
  }

  private addPlateRead(plan: AssignedPlan, s: ServedTimeline, visitId: string): void {
    const { plate } = plan.member.vehicle;
    const common = {
      id: this.ids.next('pr'),
      at: s.gateInAt - Math.round(this.rng.between(1000, 4000)),
      cameraId: GATE_CAMERA_ID,
      gateId: GATE_ID,
      source: 'camera' as const,
      plate,
      matchedVisitId: visitId,
      latencyMs: Math.round(this.rng.between(350, 1400)),
    };
    const snapshot = this.cameraFrame(plan.member.vehicle.type, plate, common.at);
    if (plan.arrival === 'walk_in') {
      this.rows.plateReads.push({
        ...common,
        raw: plate,
        confidence: round3(this.rng.between(0.88, 0.98)),
        matchedPlate: null,
        distance: null,
        decision: 'confirm',
        reason: 'no_booking',
        snapshot,
      });
      return;
    }
    const fuzzyRaw = this.rng.chance(0.05) ? confusePlate(plate, this.rng) : null;
    this.rows.plateReads.push({
      ...common,
      raw: fuzzyRaw ?? plate,
      confidence: round3(fuzzyRaw ? this.rng.between(0.72, 0.84) : this.rng.between(0.88, 0.99)),
      matchedPlate: plate,
      distance: fuzzyRaw ? 1 : 0,
      decision: fuzzyRaw ? 'confirm' : 'auto_open',
      reason: fuzzyRaw ? 'fuzzy_match' : 'match',
      snapshot,
    });
  }

  /**
   * Кадр демо-камеры, как у живого КПП: фото грузовика того же типа, ночью — ИК-режим
   * (то же правило 20:00–06:00, что в adapters/camera/demo-frame.ts; сид адаптеры не импортирует).
   */
  private cameraFrame(vehicleType: VehicleType, plate: string, at: number): CameraSnapshotDTO {
    const { hour } = toLocalParts(at, this.utcOffsetMin);
    return { kind: 'demo', photoId: frontPhotoFor(vehicleType, plate).id, night: hour >= 20 || hour < 6 };
  }

  /** Накладная: привоз — от поставщика до выезда, вывоз — выписывает завод после погрузки. */
  private addWaybill(plan: AssignedPlan, s: ServedTimeline, w: VisitWeights, visitId: string): string {
    const id = this.ids.next('wb');
    const kind = this.rng.chance(plan.day.ettnShare) ? 'ettn' : 'paper';
    const issuedAt =
      plan.material.direction === 'inbound'
        ? (s.departedAt ?? s.arrivedAt - minutes(plan.supplier.typicalMinutes)) -
          minutes(this.rng.between(10, 40))
        : s.weigh2At + minutes(this.rng.between(1, 3));
    this.rows.waybills.push({
      id,
      kind,
      number: this.ids.waybillNumber(kind),
      supplierId: plan.supplier.id,
      materialId: plan.material.id,
      plate: plan.member.vehicle.plate,
      driverId: plan.member.driver.id,
      declaredNetKg: w.declaredKg,
      issuedAt: Math.round(issuedAt),
      status: 'delivered',
      visitId,
    });
    return id;
  }

  private addStockMovement(plan: VisitPlan, s: ServedTimeline, w: VisitWeights, visitId: string): void {
    const inbound = plan.material.direction === 'inbound';
    this.rows.stockMovements.push({
      id: this.ids.next('sm'),
      materialId: plan.material.id,
      at: s.weigh2At,
      deltaT: round3(((inbound ? 1 : -1) * w.netKg) / 1000),
      reason: inbound ? 'delivery' : 'shipment',
      visitId,
    });
  }

  private addWeightAlert(plan: AssignedPlan, s: ServedTimeline, w: VisitWeights, visitId: string): void {
    const ackAt = s.weigh2At + minutes(this.rng.between(2, 8));
    this.rows.alerts.push({
      id: this.ids.next('al'),
      at: s.weigh2At,
      type: 'weight_discrepancy',
      severity: w.verdict === 'critical' ? 'critical' : 'warning',
      status: 'resolved',
      visitId,
      plate: plan.member.vehicle.plate,
      materialId: plan.material.id,
      supplierId: plan.supplier.id,
      params: {
        declaredKg: w.declaredKg,
        netKg: w.netKg,
        diffKg: w.diffKg,
        diffPct: w.diffPct,
        toleranceKg: w.toleranceKg,
      },
      dedupeKey: `weight_discrepancy:${visitId}`,
      ackBy: DISPATCHER_ID,
      ackAt,
      resolvedAt: ackAt + minutes(this.rng.between(5, 20)),
    });
  }

  /** Неявка: ИИ освободил окно, диспетчер видел информационную тревогу. */
  private addNoShow(plan: AssignedPlan, at: number, visitId: string): void {
    this.rows.aiDecisions.push({
      id: this.ids.next('aid'),
      at,
      kind: 'no_show',
      status: 'applied',
      visitId,
      fromSlotStart: plan.slotStart,
      toSlotStart: null,
      reason: 'no_show',
      params: {},
      by: 'ai',
      expiresAt: null,
      resolvedAt: at,
    });
    this.rows.alerts.push({
      id: this.ids.next('al'),
      at,
      type: 'no_show',
      severity: 'info',
      status: 'resolved',
      visitId,
      plate: plan.member.vehicle.plate,
      materialId: plan.material.id,
      supplierId: plan.supplier.id,
      params: {},
      dedupeKey: `no_show:${visitId}`,
      ackBy: 'ai',
      ackAt: at,
      resolvedAt: at,
    });
  }
}

function etaSourceFor(plan: VisitPlan): EtaSource {
  if (!plan.served || plan.arrival === 'walk_in') return 'none';
  if (plan.channel === 'app') return 'gps';
  return plan.channel === 'sms' ? 'depart_tap' : 'schedule';
}

/** Какие напоминания успели уйти: только те, что позже момента записи. */
function remindersFor(plan: VisitPlan): string[] {
  const slotStart = plan.slotStart;
  if (slotStart === null) return [];
  return REMINDERS.filter(([, before]) => slotStart - before > plan.bookedAt).map(([code]) => code);
}

/** Подменяет один «путаемый» символ — так выглядит неуверенное прочтение камеры. */
function confusePlate(plate: string, rng: Rng): string | null {
  const positions = [...plate].flatMap((ch, i) => (OCR_CONFUSIONS[ch] ? [i] : []));
  if (positions.length === 0) return null;
  const i = rng.pick(positions);
  return plate.slice(0, i) + OCR_CONFUSIONS[plate[i]!]! + plate.slice(i + 1);
}
