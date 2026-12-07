/**
 * Схема SQLite (Drizzle ORM). Один файл БД на заводском мини-ПК — работает без интернета.
 *
 * Соглашения:
 *  - время — INTEGER мс Unix (UTC);
 *  - массы — кг (INTEGER/REAL), запасы — тонны (REAL);
 *  - булевы — INTEGER {mode:'boolean'};
 *  - JSON — TEXT {mode:'json'} с явным типом.
 *
 * Миграции: `npx drizzle-kit generate` (apps/server/drizzle), применяются при старте сервера.
 */
import { index, integer, primaryKey, real, sqliteTable, text, uniqueIndex } from 'drizzle-orm/sqlite-core';
import type {
  AiDecisionKind,
  AiDecisionStatus,
  AlertSeverity,
  AlertStatus,
  AlertType,
  CameraSnapshotDTO,
  Channel,
  Direction,
  EtaSource,
  Lang,
  NotificationKind,
  Params,
  PlateDecision,
  PointKind,
  ReasonCode,
  StaffRole,
  VehicleType,
  VisitStatus,
  WaybillKind,
  WeightVerdict,
} from '@tz/shared';

const bool = (name: string) => integer(name, { mode: 'boolean' });
const json = <T>(name: string) => text(name, { mode: 'json' }).$type<T>();

// ───────────────────────────── Справочники ─────────────────────────────

/** Ключ-значение: настройки завода (key='settings'), состояние демо и т.п. */
export const kv = sqliteTable('kv', {
  key: text('key').primaryKey(),
  value: json<unknown>('value').notNull(),
});

/**
 * Точки завода (КПП, весы, места разгрузки/погрузки, стоянка): справочник без геометрии.
 * Координаты — только в ГИС-слое площадки (SiteDTO, связь по pointId), чтобы не было двух правд.
 */
export const points = sqliteTable('points', {
  id: text('id').primaryKey(),
  kind: text('kind').$type<PointKind>().notNull(),
  nameRu: text('name_ru').notNull(),
  nameKk: text('name_kk').notNull(),
  nameEn: text('name_en').notNull(),
  materialIds: json<string[]>('material_ids').notNull(),
  sort: integer('sort').notNull().default(0),
});

export const materials = sqliteTable('materials', {
  id: text('id').primaryKey(),
  code: text('code').notNull(),
  nameRu: text('name_ru').notNull(),
  nameKk: text('name_kk').notNull(),
  nameEn: text('name_en').notNull(),
  direction: text('direction').$type<Direction>().notNull(),
  color: text('color').notNull(),
  stockT: real('stock_t').notNull(),
  capacityT: real('capacity_t').notNull(),
  minStockT: real('min_stock_t').notNull(),
  ratePerDayT: real('rate_per_day_t').notNull(),
  tolerancePct: real('tolerance_pct').notNull(),
  toleranceKg: real('tolerance_kg').notNull(),
  priceKztPerT: real('price_kzt_per_t').notNull(),
  pointId: text('point_id').notNull(),
  sort: integer('sort').notNull().default(0),
});

export const routes = sqliteTable('routes', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  /** [lat, lon][] от точки погрузки до ворот завода (последняя точка — site.gate). */
  polyline: json<[number, number][]>('polyline').notNull(),
  /** Расстояние по дорогам до ворот, км (полилиния может быть чуть короче — упрощённая геометрия). */
  lengthKm: real('length_km').notNull(),
  typicalMinutes: real('typical_minutes').notNull(),
  /** 24 значения средней скорости, км/ч, по часу суток (обучается после каждого рейса). */
  speedProfile: json<number[]>('speed_profile').notNull(),
  /** Дисперсия ошибки ln(T_факт/T_прогноз) — обучается (EMA). */
  kappa2: real('kappa2').notNull().default(0.0144),
  /** Ожидаемые остановки, мин на км. */
  stopRateMinPerKm: real('stop_rate_min_per_km').notNull().default(0.1),
});

export const suppliers = sqliteTable('suppliers', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  bin: text('bin').notNull(),
  kind: text('kind').$type<'supplier' | 'customer' | 'carrier'>().notNull(),
  materialIds: json<string[]>('material_ids').notNull(),
  routeId: text('route_id'),
  distanceKm: real('distance_km'),
});

export const staffUsers = sqliteTable('staff_users', {
  id: text('id').primaryKey(),
  role: text('role').$type<StaffRole>().notNull(),
  name: text('name').notNull(),
  /** sha256(pin + salt), hex. */
  pinHash: text('pin_hash').notNull(),
});

// ───────────────────────────── Водители и машины ─────────────────────────────

export const drivers = sqliteTable(
  'drivers',
  {
    id: text('id').primaryKey(),
    phone: text('phone').notNull(),
    name: text('name').notNull(),
    lang: text('lang').$type<Lang>().notNull().default('ru'),
    rating: real('rating').notNull().default(4.5),
    trips: integer('trips').notNull().default(0),
    onTimeTrips: integer('on_time_trips').notNull().default(0),
    streak: integer('streak').notNull().default(0),
    noShows30d: integer('no_shows_30d').notNull().default(0),
    /** Персональная поправка ETA (доля), обучается онлайн; см. domain/eta. */
    etaBias: real('eta_bias').notNull().default(0),
    etaBiasN: integer('eta_bias_n').notNull().default(0),
    simulated: bool('simulated').notNull().default(false),
    createdAt: integer('created_at').notNull(),
  },
  (t) => [uniqueIndex('drivers_phone_uq').on(t.phone)],
);

export const otpCodes = sqliteTable('otp_codes', {
  phone: text('phone').primaryKey(),
  codeHash: text('code_hash').notNull(),
  expiresAt: integer('expires_at').notNull(),
  attempts: integer('attempts').notNull().default(0),
  sentAt: integer('sent_at').notNull(),
});

export const vehicles = sqliteTable(
  'vehicles',
  {
    /** Нормализованный госномер, «245KZA02». */
    plate: text('plate').primaryKey(),
    type: text('type').$type<VehicleType>().notNull(),
    tareKg: real('tare_kg').notNull(),
    maxPayloadKg: real('max_payload_kg').notNull(),
    /** Допустимая полная масса состава, кг (для предупреждения о перегрузе). */
    maxGrossKg: real('max_gross_kg').notNull().default(40000),
    driverId: text('driver_id'),
    createdAt: integer('created_at').notNull(),
  },
  (t) => [index('vehicles_driver_idx').on(t.driverId)],
);

export const waybills = sqliteTable(
  'waybills',
  {
    id: text('id').primaryKey(),
    kind: text('kind').$type<WaybillKind>().notNull(),
    number: text('number').notNull(),
    supplierId: text('supplier_id').notNull(),
    materialId: text('material_id').notNull(),
    plate: text('plate').notNull(),
    driverId: text('driver_id'),
    declaredNetKg: real('declared_net_kg').notNull(),
    issuedAt: integer('issued_at').notNull(),
    status: text('status').$type<'issued' | 'in_transit' | 'delivered' | 'cancelled'>().notNull(),
    visitId: text('visit_id'),
  },
  (t) => [index('waybills_plate_idx').on(t.plate)],
);

// ───────────────────────────── Визиты ─────────────────────────────

/** Внутреннее состояние ETA-алгоритма (domain/eta.ts владеет формой). */
export interface EtaState {
  routeIdx: number;
  vEmaMs: number | null;
  offRouteCount: number;
  stationarySince: number | null;
  lastPingAt: number | null;
  lastAlongM: number | null;
  /** Сколько оценок подряд P(опоздания) > 0.8 — гистерезис перед переносом. */
  lateStreak: number;
  /** Прогноз, зафиксированный на контрольных точках (100/50/20/5 км) — для обучения поправки водителя. */
  checkpoints: { distKm: number; at: number; predictedArrivalAt: number }[];
  /**
   * Водитель сообщил «опаздываю»: приедет не раньше этого момента (окно на момент сообщения + N мин).
   * Нижняя граница прогноза (domain/eta withArrivalFloor) — переживает перенос окна; ведёт сервис
   * (services/tracking): снимается при выезде и когда GPS показал, что машина едет.
   */
  reportedArrivalAt?: number | null;
  /**
   * Координата прогресса (как lastAlongM) на момент сообщения в пути — от неё меряем, проехала ли
   * машина после слов «опаздываю». null — GPS ещё не было: точкой отсчёта станет первый пинг.
   */
  reportedAlongM?: number | null;
}

export const visits = sqliteTable(
  'visits',
  {
    id: text('id').primaryKey(),
    /** Порядковый номер для людей: ТЖ-0001. */
    seq: integer('seq').notNull(),
    status: text('status').$type<VisitStatus>().notNull(),
    direction: text('direction').$type<Direction>().notNull(),
    channel: text('channel').$type<Channel>().notNull(),
    simulated: bool('simulated').notNull().default(false),
    plate: text('plate').notNull(),
    vehicleType: text('vehicle_type').$type<VehicleType>().notNull(),
    driverId: text('driver_id').notNull(),
    materialId: text('material_id').notNull(),
    supplierId: text('supplier_id'),
    waybillId: text('waybill_id'),
    slotStart: integer('slot_start'),
    slotEnd: integer('slot_end'),
    originalSlotStart: integer('original_slot_start'),
    priority: real('priority').notNull().default(0),
    priorityReasons: json<ReasonCode[]>('priority_reasons').notNull(),

    etaAt: integer('eta_at'),
    etaP10At: integer('eta_p10_at'),
    etaP90At: integer('eta_p90_at'),
    etaPLate: real('eta_p_late'),
    etaDistanceKm: real('eta_distance_km'),
    etaSpeedKmh: real('eta_speed_kmh'),
    etaLat: real('eta_lat'),
    etaLon: real('eta_lon'),
    etaSource: text('eta_source').$type<EtaSource>().notNull().default('none'),
    etaTraffic: real('eta_traffic'),
    etaStopped: bool('eta_stopped').notNull().default(false),
    etaUpdatedAt: integer('eta_updated_at'),
    etaState: json<EtaState>('eta_state'),

    delayReportedMin: integer('delay_reported_min'),
    earlyReport: bool('early_report').notNull().default(false),
    breakdownAt: integer('breakdown_at'),
    standby: bool('standby').notNull().default(false),
    autoMoves: integer('auto_moves').notNull().default(0),
    reweighRequestedAt: integer('reweigh_requested_at'),
    holdReason: text('hold_reason'),
    weighbridgeId: text('weighbridge_id'),
    pointId: text('point_id'),
    callCount: integer('call_count').notNull().default(0),
    /** Последний запрос «Машина стоит — всё в порядке?», мс. */
    stopCheckAt: integer('stop_check_at'),

    bookedAt: integer('booked_at').notNull(),
    confirmedAt: integer('confirmed_at'),
    departedAt: integer('departed_at'),
    arrivedAt: integer('arrived_at'),
    calledAt: integer('called_at'),
    gateInAt: integer('gate_in_at'),
    weigh1At: integer('weigh1_at'),
    weigh1Kg: real('weigh1_kg'),
    processingAt: integer('processing_at'),
    weigh2At: integer('weigh2_at'),
    weigh2Kg: real('weigh2_kg'),
    netKg: real('net_kg'),
    diffKg: real('diff_kg'),
    diffPct: real('diff_pct'),
    toleranceKg: real('tolerance_kg'),
    verdict: text('verdict').$type<WeightVerdict>(),
    gateOutAt: integer('gate_out_at'),
    cancelledAt: integer('cancelled_at'),
    cancelReason: text('cancel_reason'),
    /** Код пропуска (QR) — случайный, не угадывается. */
    passCode: text('pass_code').notNull(),
    /** Какие напоминания уже отправлены: 'T12h','T2h','T30m','leave'. */
    remindersSent: json<string[]>('reminders_sent').notNull(),
    createdAt: integer('created_at').notNull(),
    updatedAt: integer('updated_at').notNull(),
  },
  (t) => [
    index('visits_status_idx').on(t.status),
    index('visits_slot_idx').on(t.slotStart),
    index('visits_driver_idx').on(t.driverId),
    index('visits_plate_idx').on(t.plate),
    uniqueIndex('visits_seq_uq').on(t.seq),
    uniqueIndex('visits_pass_uq').on(t.passCode),
  ],
);

/** Журнал аудита по визиту: кто, что, когда. Неизменяемый. */
export const visitEvents = sqliteTable(
  'visit_events',
  {
    id: text('id').primaryKey(),
    visitId: text('visit_id').notNull(),
    at: integer('at').notNull(),
    type: text('type').notNull(),
    actor: text('actor').notNull(),
    data: json<Params>('data').notNull(),
  },
  (t) => [index('visit_events_visit_idx').on(t.visitId, t.at)],
);

export const locationPings = sqliteTable(
  'location_pings',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    visitId: text('visit_id').notNull(),
    at: integer('at').notNull(),
    lat: real('lat').notNull(),
    lon: real('lon').notNull(),
    speedKmh: real('speed_kmh'),
    accuracyM: real('accuracy_m'),
  },
  (t) => [index('pings_visit_idx').on(t.visitId, t.at)],
);

export const weighings = sqliteTable(
  'weighings',
  {
    id: text('id').primaryKey(),
    visitId: text('visit_id').notNull(),
    scaleId: text('scale_id').notNull(),
    at: integer('at').notNull(),
    kg: real('kg').notNull(),
    /** 1 — первое, 2 — второе, 3+ — контрольные. */
    seq: integer('seq').notNull(),
    stable: bool('stable').notNull(),
    manual: bool('manual').notNull().default(false),
    operator: text('operator').notNull(),
  },
  (t) => [index('weighings_visit_idx').on(t.visitId)],
);

export const plateReads = sqliteTable(
  'plate_reads',
  {
    id: text('id').primaryKey(),
    at: integer('at').notNull(),
    cameraId: text('camera_id').notNull(),
    gateId: text('gate_id').notNull(),
    source: text('source').$type<'camera' | 'webcam' | 'manual' | 'pass'>().notNull(),
    plate: text('plate').notNull(),
    raw: text('raw').notNull(),
    confidence: real('confidence').notNull(),
    matchedVisitId: text('matched_visit_id'),
    matchedPlate: text('matched_plate'),
    distance: real('distance'),
    decision: text('decision').$type<PlateDecision>().notNull(),
    reason: text('reason').notNull(),
    latencyMs: real('latency_ms').notNull(),
    /** Кадр события (фото демо-библиотеки, сохранённый снимок камеры или ссылка); null — ручной ввод, QR. */
    snapshot: json<CameraSnapshotDTO>('snapshot'),
  },
  (t) => [index('plate_reads_at_idx').on(t.at)],
);

// ───────────────────────────── ИИ, тревоги, уведомления ─────────────────────────────

export const alerts = sqliteTable(
  'alerts',
  {
    id: text('id').primaryKey(),
    at: integer('at').notNull(),
    type: text('type').$type<AlertType>().notNull(),
    severity: text('severity').$type<AlertSeverity>().notNull(),
    status: text('status').$type<AlertStatus>().notNull(),
    visitId: text('visit_id'),
    plate: text('plate'),
    materialId: text('material_id'),
    supplierId: text('supplier_id'),
    params: json<Params>('params').notNull(),
    /** Чтобы не плодить одинаковые тревоги: тип + объект. */
    dedupeKey: text('dedupe_key').notNull(),
    ackBy: text('ack_by'),
    ackAt: integer('ack_at'),
    resolvedAt: integer('resolved_at'),
  },
  (t) => [index('alerts_status_idx').on(t.status, t.at), index('alerts_dedupe_idx').on(t.dedupeKey)],
);

export const aiDecisions = sqliteTable(
  'ai_decisions',
  {
    id: text('id').primaryKey(),
    at: integer('at').notNull(),
    kind: text('kind').$type<AiDecisionKind>().notNull(),
    status: text('status').$type<AiDecisionStatus>().notNull(),
    visitId: text('visit_id').notNull(),
    fromSlotStart: integer('from_slot_start'),
    toSlotStart: integer('to_slot_start'),
    reason: text('reason').$type<ReasonCode>().notNull(),
    params: json<Params>('params').notNull(),
    by: text('by').notNull(),
    /** Для offered: до какого момента ждём ответа водителя. */
    expiresAt: integer('expires_at'),
    resolvedAt: integer('resolved_at'),
  },
  (t) => [index('ai_decisions_at_idx').on(t.at), index('ai_decisions_visit_idx').on(t.visitId)],
);

export const notifications = sqliteTable(
  'notifications',
  {
    id: text('id').primaryKey(),
    at: integer('at').notNull(),
    driverId: text('driver_id').notNull(),
    visitId: text('visit_id'),
    kind: text('kind').$type<NotificationKind>().notNull(),
    params: json<Params>('params').notNull(),
    read: bool('read').notNull().default(false),
  },
  (t) => [index('notifications_driver_idx').on(t.driverId, t.at)],
);

export const sms = sqliteTable(
  'sms',
  {
    id: text('id').primaryKey(),
    at: integer('at').notNull(),
    direction: text('direction').$type<'out' | 'in'>().notNull(),
    phone: text('phone').notNull(),
    text: text('text').notNull(),
    channel: text('channel').$type<'provider' | 'gsm' | 'sim'>().notNull(),
    status: text('status').$type<'queued' | 'sent' | 'delivered' | 'failed' | 'received'>().notNull(),
    visitId: text('visit_id'),
    attempts: integer('attempts').notNull().default(0),
  },
  (t) => [index('sms_at_idx').on(t.at), index('sms_phone_idx').on(t.phone)],
);

// ───────────────────────────── Склад и статистика ─────────────────────────────

export const stockMovements = sqliteTable(
  'stock_movements',
  {
    id: text('id').primaryKey(),
    materialId: text('material_id').notNull(),
    at: integer('at').notNull(),
    deltaT: real('delta_t').notNull(),
    reason: text('reason').$type<'delivery' | 'shipment' | 'consumption' | 'production' | 'adjust'>().notNull(),
    visitId: text('visit_id'),
  },
  (t) => [index('stock_mov_idx').on(t.materialId, t.at)],
);

/** Состояние CUSUM по паре (поставщик, материал) — ловит систематические приписки. */
export const supplierStats = sqliteTable(
  'supplier_stats',
  {
    supplierId: text('supplier_id').notNull(),
    materialId: text('material_id').notNull(),
    cusum: real('cusum').notNull().default(0),
    trips: integer('trips').notNull().default(0),
    /** Сумма (declared − net)/declared с последнего обнуления CUSUM — для оценки сдвига. */
    sumXSinceReset: real('sum_x_since_reset').notNull().default(0),
    nSinceReset: integer('n_since_reset').notNull().default(0),
    lastAlarmAt: integer('last_alarm_at'),
  },
  (t) => [primaryKey({ columns: [t.supplierId, t.materialId] })],
);

/** Исходящая очередь в 1С (гарантированная доставка, повторы при сбое сети). */
export const integrationOutbox = sqliteTable(
  'integration_outbox',
  {
    id: text('id').primaryKey(),
    at: integer('at').notNull(),
    kind: text('kind').$type<'onec_weighing'>().notNull(),
    payload: json<Record<string, unknown>>('payload').notNull(),
    status: text('status').$type<'queued' | 'sent' | 'failed'>().notNull(),
    attempts: integer('attempts').notNull().default(0),
    lastError: text('last_error'),
    sentAt: integer('sent_at'),
  },
  (t) => [index('outbox_status_idx').on(t.status, t.at)],
);
