/**
 * DTO — то, что ходит по сети между сервером и клиентами.
 * Все моменты времени — целые миллисекунды Unix (UTC). Клиент форматирует их
 * в часовом поясе завода (settings.utcOffsetMin), а не в поясе браузера.
 */
import { z } from 'zod';
import {
  AI_DECISION_KINDS,
  AI_DECISION_STATUSES,
  AI_MODES,
  ALERT_SEVERITIES,
  ALERT_STATUSES,
  ALERT_TYPES,
  BARRIER_STATES,
  CAPTURE_BLOCK_REASONS,
  CHANNELS,
  DIRECTIONS,
  ETA_SOURCES,
  FACILITY_KINDS,
  LANGS,
  NOTIFICATION_KINDS,
  PLATE_DECISIONS,
  POINT_KINDS,
  REASON_CODES,
  ROLES,
  SLOT_HINTS,
  SMS_CHANNELS,
  SMS_DIRECTIONS,
  SLOT_TAGS,
  SMS_STATUSES,
  STOCK_STATUSES,
  WAYBILL_KINDS,
  VEHICLE_TYPES,
  VISIT_STATUSES,
  WEIGHT_VERDICTS,
} from './constants';

export const Ms = z.number().int();
export const MsNullable = Ms.nullable();
/** Параметры для i18n-шаблонов: только примитивы. */
export const Params = z.record(z.string(), z.union([z.string(), z.number(), z.boolean(), z.null()]));
export type Params = z.infer<typeof Params>;

export const I18nText = z.object({ ru: z.string(), kk: z.string(), en: z.string() });
export type I18nText = z.infer<typeof I18nText>;

// ───────────────────────────── Справочники ─────────────────────────────

export const MaterialDTO = z.object({
  id: z.string(),
  code: z.string(),
  name: I18nText,
  direction: z.enum(DIRECTIONS),
  color: z.string(),
  stockT: z.number(),
  capacityT: z.number(),
  minStockT: z.number(),
  /** Расход в сутки (сырьё) или выпуск в сутки (продукция), тонн. */
  ratePerDayT: z.number(),
  tolerancePct: z.number(),
  toleranceKg: z.number(),
  priceKztPerT: z.number(),
  pointId: z.string(),
});
export type MaterialDTO = z.infer<typeof MaterialDTO>;

export const PlantPointDTO = z.object({
  id: z.string(),
  kind: z.enum(POINT_KINDS),
  name: I18nText,
  /** Географические координаты точки (WGS 84) — центр места на ГИС-слое площадки (SiteDTO). */
  lat: z.number(),
  lon: z.number(),
  materialIds: z.array(z.string()),
});
export type PlantPointDTO = z.infer<typeof PlantPointDTO>;

export const SupplierDTO = z.object({
  id: z.string(),
  name: z.string(),
  bin: z.string(),
  kind: z.enum(['supplier', 'customer', 'carrier']),
  materialIds: z.array(z.string()),
  routeId: z.string().nullable(),
  distanceKm: z.number().nullable(),
});
export type SupplierDTO = z.infer<typeof SupplierDTO>;

export const RouteDTO = z.object({
  id: z.string(),
  name: z.string(),
  /** [lat, lon][] от точки отправления до ворот завода. */
  polyline: z.array(z.tuple([z.number(), z.number()])),
  lengthKm: z.number(),
  typicalMinutes: z.number(),
});
export type RouteDTO = z.infer<typeof RouteDTO>;

export const DriverDTO = z.object({
  id: z.string(),
  phone: z.string(),
  name: z.string(),
  lang: z.enum(LANGS),
  /** 0..5, считается из пунктуальности и честных предупреждений. */
  rating: z.number(),
  trips: z.number().int(),
  onTimePct: z.number(),
  /** «Надёжный водитель» — получает ранний доступ к записи. */
  reliable: z.boolean(),
  /** Сколько рейсов подряд вовремя (поощрение, без публичных рейтингов). */
  streak: z.number().int(),
  /** Неявок за 30 дней (3+ → нужно подтверждать за 2 ч). */
  noShows30d: z.number().int(),
  createdAt: Ms,
});
export type DriverDTO = z.infer<typeof DriverDTO>;

export const VehicleDTO = z.object({
  plate: z.string(),
  type: z.enum(VEHICLE_TYPES),
  tareKg: z.number(),
  maxPayloadKg: z.number(),
});
export type VehicleDTO = z.infer<typeof VehicleDTO>;

export const WaybillDTO = z.object({
  id: z.string(),
  kind: z.enum(WAYBILL_KINDS),
  number: z.string(),
  supplierId: z.string(),
  supplierName: z.string(),
  materialId: z.string(),
  plate: z.string(),
  declaredNetKg: z.number(),
  issuedAt: Ms,
  status: z.enum(['issued', 'in_transit', 'delivered', 'cancelled']),
});
export type WaybillDTO = z.infer<typeof WaybillDTO>;

// ───────────────────────────── Визит ─────────────────────────────

export const EtaDTO = z.object({
  /** Медиана прогноза прибытия. */
  at: MsNullable,
  /** Окно прогноза: 10-й и 90-й процентили — водителю показываем окно, а не минуту. */
  p10At: MsNullable,
  p90At: MsNullable,
  /** Вероятность приехать позже конца слота + льготы, 0..1. */
  pLate: z.number().nullable(),
  distanceKm: z.number().nullable(),
  speedKmh: z.number().nullable(),
  lat: z.number().nullable(),
  lon: z.number().nullable(),
  source: z.enum(ETA_SOURCES),
  trafficFactor: z.number().nullable(),
  /** Машина стоит дольше порога вдали от завода. */
  stopped: z.boolean(),
  updatedAt: MsNullable,
});
export type EtaDTO = z.infer<typeof EtaDTO>;

export const VisitTimesDTO = z.object({
  bookedAt: Ms,
  /** Подтвердил «Еду» (запрос за 2 ч до окна). */
  confirmedAt: MsNullable,
  departedAt: MsNullable,
  arrivedAt: MsNullable,
  calledAt: MsNullable,
  gateInAt: MsNullable,
  weigh1At: MsNullable,
  processingAt: MsNullable,
  weigh2At: MsNullable,
  gateOutAt: MsNullable,
  cancelledAt: MsNullable,
});
export type VisitTimesDTO = z.infer<typeof VisitTimesDTO>;

export const VisitWeightsDTO = z.object({
  firstKg: z.number().nullable(),
  secondKg: z.number().nullable(),
  netKg: z.number().nullable(),
  /** declared − net. >0 — недовоз (по накладной больше, чем привезли). */
  diffKg: z.number().nullable(),
  diffPct: z.number().nullable(),
  toleranceKg: z.number().nullable(),
  verdict: z.enum(WEIGHT_VERDICTS).nullable(),
});
export type VisitWeightsDTO = z.infer<typeof VisitWeightsDTO>;

export const VisitDTO = z.object({
  id: z.string(),
  /** Человекочитаемый номер рейса, например «ТЖ-0142». */
  number: z.string(),
  status: z.enum(VISIT_STATUSES),
  direction: z.enum(DIRECTIONS),
  channel: z.enum(CHANNELS),
  /** Создан демо-симулятором (а не живым человеком). */
  simulated: z.boolean(),
  plate: z.string(),
  vehicleType: z.enum(VEHICLE_TYPES),
  driverId: z.string(),
  driverName: z.string(),
  driverPhone: z.string(),
  driverLang: z.enum(LANGS),
  driverReliable: z.boolean(),
  materialId: z.string(),
  supplierId: z.string().nullable(),
  supplierName: z.string().nullable(),
  waybillId: z.string().nullable(),
  waybillNumber: z.string().nullable(),
  declaredNetKg: z.number().nullable(),
  slotStart: MsNullable,
  slotEnd: MsNullable,
  /** Слот при записи — чтобы показывать, что ИИ переносил. */
  originalSlotStart: MsNullable,
  priority: z.number(),
  priorityReasons: z.array(z.enum(REASON_CODES)),
  eta: EtaDTO,
  delayReportedMin: z.number().nullable(),
  /** Предупредил об опоздании заранее (≥60 мин до окна) — правило F2. */
  earlyReport: z.boolean(),
  breakdownAt: MsNullable,
  /** Приехал позже окна + льготы — обслуживается в свободные окна (F3). */
  standby: z.boolean(),
  /** Сколько раз ИИ переносил автоматически (не больше settings.maxAutoMoves). */
  autoMoves: z.number().int(),
  /** Водитель попросил контрольное взвешивание. */
  reweighRequestedAt: MsNullable,
  /** Позиция в очереди на въезд среди прибывших/вызванных (1 — следующий). */
  queuePosition: z.number().int().nullable(),
  /**
   * Машино-место на буферной стоянке (1…N, как `stall_N` в ГИС-слое) — есть у прибывших и вызванных.
   * Закрепляется за рейсом при приезде и не меняется, пока машина стоит. Необязательное — старые клиенты
   * и сохранённые без связи ответы его не знают.
   */
  parkingStall: z.number().int().nullable().optional(),
  /** Место в очереди закрепил диспетчер (ручной порядок): ИИ его не меняет. */
  queuePinned: z.boolean().optional(),
  weighbridgeId: z.string().nullable(),
  pointId: z.string().nullable(),
  times: VisitTimesDTO,
  weights: VisitWeightsDTO,
  holdReason: z.string().nullable(),
  /** Код пропуска для QR (резерв, если камера не прочитала номер). */
  passCode: z.string(),
});
export type VisitDTO = z.infer<typeof VisitDTO>;

export const VisitEventDTO = z.object({
  id: z.string(),
  visitId: z.string(),
  at: Ms,
  type: z.string(),
  actor: z.string(),
  data: Params,
});
export type VisitEventDTO = z.infer<typeof VisitEventDTO>;

// ───────────────────────────── Слоты ─────────────────────────────

export const SlotDTO = z.object({
  start: Ms,
  end: Ms,
  capacity: z.number().int(),
  booked: z.number().int(),
  /** booked / capacity — для полосок загрузки. */
  load: z.number(),
  available: z.boolean(),
  recommended: z.boolean(),
  /** Прогноз ожидания у ворот при записи на этот слот, мин. */
  predictedWaitMin: z.number().nullable(),
  hints: z.array(z.enum(SLOT_HINTS)),
  /** Для трёх рекомендуемых: «Без очереди» / «Ближайший» / «Нужен заводу». */
  tag: z.enum(SLOT_TAGS).nullable(),
  /** Когда выезжать, чтобы успеть к началу окна (если известно, откуда едет). */
  leaveAt: MsNullable,
});
export type SlotDTO = z.infer<typeof SlotDTO>;

// ───────────────────────────── ИИ, тревоги, уведомления ─────────────────────────────

export const AiDecisionDTO = z.object({
  id: z.string(),
  at: Ms,
  kind: z.enum(AI_DECISION_KINDS),
  status: z.enum(AI_DECISION_STATUSES),
  visitId: z.string(),
  visitNumber: z.string(),
  plate: z.string(),
  fromSlotStart: MsNullable,
  toSlotStart: MsNullable,
  reason: z.enum(REASON_CODES),
  /** Параметры объяснения: etaAt, pLate, waitingMin, materialId, hoursToMin, otherPlate… */
  params: Params,
  /** Кто принял: 'ai' или id сотрудника. */
  by: z.string(),
});
export type AiDecisionDTO = z.infer<typeof AiDecisionDTO>;

export const AlertDTO = z.object({
  id: z.string(),
  at: Ms,
  type: z.enum(ALERT_TYPES),
  severity: z.enum(ALERT_SEVERITIES),
  status: z.enum(ALERT_STATUSES),
  visitId: z.string().nullable(),
  plate: z.string().nullable(),
  materialId: z.string().nullable(),
  supplierId: z.string().nullable(),
  params: Params,
  ackBy: z.string().nullable(),
  ackAt: MsNullable,
});
export type AlertDTO = z.infer<typeof AlertDTO>;

export const DriverNotificationDTO = z.object({
  id: z.string(),
  at: Ms,
  driverId: z.string(),
  visitId: z.string().nullable(),
  kind: z.enum(NOTIFICATION_KINDS),
  params: Params,
  read: z.boolean(),
});
export type DriverNotificationDTO = z.infer<typeof DriverNotificationDTO>;

export const SmsDTO = z.object({
  id: z.string(),
  at: Ms,
  direction: z.enum(SMS_DIRECTIONS),
  phone: z.string(),
  text: z.string(),
  channel: z.enum(SMS_CHANNELS),
  status: z.enum(SMS_STATUSES),
  visitId: z.string().nullable(),
});
export type SmsDTO = z.infer<typeof SmsDTO>;

// ───────────────────────────── Оборудование ─────────────────────────────

/**
 * Кадр камеры к событию распознавания.
 *  - url  — настоящий снимок от ANPR-камеры (кадр сохранён сервером или ссылка камеры);
 *           plateQuad — углы номера на кадре (TL, TR, BR, BL, px), если камера их отдаёт;
 *  - demo — демо-стенд: реальное фото из библиотеки /camera/photos.json, номер накладывается
 *           клиентом по разметке фото; night — ночной ИК-режим (по времени завода).
 */
export const CameraSnapshotDTO = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('url'),
    url: z.string(),
    width: z.number().int(),
    height: z.number().int(),
    plateQuad: z.array(z.tuple([z.number(), z.number()])).length(4).nullable(),
  }),
  z.object({ kind: z.literal('demo'), photoId: z.string(), night: z.boolean() }),
]);
export type CameraSnapshotDTO = z.infer<typeof CameraSnapshotDTO>;

export const PlateReadDTO = z.object({
  id: z.string(),
  at: Ms,
  cameraId: z.string(),
  gateId: z.string(),
  /** Нормализованный номер после коррекции по формату. */
  plate: z.string(),
  raw: z.string(),
  confidence: z.number(),
  matchedVisitId: z.string().nullable(),
  matchedPlate: z.string().nullable(),
  /** Расстояние Левенштейна до найденного номера. */
  distance: z.number().int().nullable(),
  decision: z.enum(PLATE_DECISIONS),
  /** Коды причины решения: 'match', 'fuzzy_match', 'no_booking', 'low_confidence', 'too_early', 'manual'. */
  reason: z.string(),
  latencyMs: z.number(),
  /** Кадр, по которому распознан номер; null — ввод вручную / по QR. */
  snapshot: CameraSnapshotDTO.nullable(),
});
export type PlateReadDTO = z.infer<typeof PlateReadDTO>;

/** Датчики полосы КПП: индукционная петля под машиной, ИК-барьер безопасности под стрелой, светофор. */
export const GateSensorsDTO = z.object({
  /** Петля перед шлагбаумом: машина стоит на въезде (по ней камера делает кадр). */
  loopOccupied: z.boolean(),
  /** ИК-луч под стрелой перекрыт: машина проезжает — стрелу опускать нельзя. */
  irBeamBlocked: z.boolean(),
  trafficLight: z.enum(['red', 'green', 'off']),
  /** Связь с контроллером шлагбаума. */
  controllerOnline: z.boolean(),
});
export type GateSensorsDTO = z.infer<typeof GateSensorsDTO>;

export const GateStateDTO = z.object({
  gateId: z.string(),
  name: I18nText,
  barrier: z.enum(BARRIER_STATES),
  lastRead: PlateReadDTO.nullable(),
  /** Визит, который сейчас на КПП (если есть). */
  currentVisitId: z.string().nullable(),
  sensors: GateSensorsDTO,
});
export type GateStateDTO = z.infer<typeof GateStateDTO>;

/**
 * Датчики весовой платформы:
 *  - тензодатчики (обычно 6–8 на 18-метровой платформе): нагрузка на каждый, кг;
 *  - ИК-датчики положения на въезде и выезде платформы: луч перекрыт — машина стоит не целиком
 *    (колесо на краю), фиксировать вес нельзя (известная схема обмана — «ось мимо весов»);
 *  - светофоры въезда/выезда; признаки терминала: стабильно, ноль в норме, связь.
 */
export const ScaleSensorsDTO = z.object({
  cellsKg: z.array(z.number()),
  entryBeamBlocked: z.boolean(),
  exitBeamBlocked: z.boolean(),
  lightEntry: z.enum(['red', 'green']),
  lightExit: z.enum(['red', 'green']),
  terminalStable: z.boolean(),
  zeroOk: z.boolean(),
  link: z.enum(['ok', 'lost']),
});
export type ScaleSensorsDTO = z.infer<typeof ScaleSensorsDTO>;

export const ScaleStateDTO = z.object({
  id: z.string(),
  name: I18nText,
  kg: z.number(),
  stable: z.boolean(),
  online: z.boolean(),
  visitId: z.string().nullable(),
  plate: z.string().nullable(),
  step: z.enum(['idle', 'first', 'second']),
  updatedAt: Ms,
  /** Показания датчиков платформы; null — терминал их не отдаёт. */
  sensors: ScaleSensorsDTO.nullable(),
  /**
   * Почему вес машины на платформе сейчас не записывается по терминалу; null — ничто не мешает
   * (или записывать нечего: платформа пуста, вес уже записан). offline — нет связи с терминалом
   * (показывается и при пустой платформе); beam_blocked — машина стоит не целиком;
   * not_stable — вес ещё колеблется.
   */
  captureBlock: z.enum(CAPTURE_BLOCK_REASONS).nullable(),
});
export type ScaleStateDTO = z.infer<typeof ScaleStateDTO>;

// ───────────────────────────── Аналитика ─────────────────────────────

export const StockForecastDTO = z.object({
  materialId: z.string(),
  points: z.array(z.object({ at: Ms, stockT: z.number() })),
  expectedDeliveriesT: z.number(),
  /** Часов до минимального остатка (сырьё); null — не грозит в горизонте прогноза. */
  hoursToMin: z.number().nullable(),
  /** Часов до переполнения (продукция); null — не грозит. */
  hoursToFull: z.number().nullable(),
  coverDays: z.number(),
  /** 0..1 — насколько срочно нужны машины с этим материалом. */
  urgency: z.number(),
  status: z.enum(STOCK_STATUSES),
});
export type StockForecastDTO = z.infer<typeof StockForecastDTO>;

export const KpiDTO = z.object({
  from: Ms,
  to: Ms,
  arrivals: z.number().int(),
  /** Доля заездов по слоту, % (цель пилота — 80%). */
  bySlotPct: z.number(),
  avgGateWaitMin: z.number(),
  baselineGateWaitMin: z.number(),
  avgTurnaroundMin: z.number(),
  completed: z.number().int(),
  baselineCompleted: z.number(),
  onSite: z.number().int(),
  waiting: z.number().int(),
  enRoute: z.number().int(),
  noShows: z.number().int(),
  discrepancies: z.number().int(),
  flaggedKg: z.number(),
  weighbridgeUtilPct: z.number(),
});
export type KpiDTO = z.infer<typeof KpiDTO>;

export const HourlyPointDTO = z.object({
  /** Начало часа, мс. */
  hour: Ms,
  baseline: z.number(),
  planned: z.number(),
  actual: z.number(),
  capacity: z.number(),
});
export type HourlyPointDTO = z.infer<typeof HourlyPointDTO>;

// ───────────────────────────── Настройки и часы ─────────────────────────────

export const FacilityDTO = z.object({
  kind: z.enum(FACILITY_KINDS),
  name: I18nText,
  hours: z.string(),
});
export type FacilityDTO = z.infer<typeof FacilityDTO>;

export const ShiftDTO = z.object({ id: z.string(), name: z.string(), start: z.string(), end: z.string() });
export type ShiftDTO = z.infer<typeof ShiftDTO>;

export const SettingsDTO = z.object({
  plantName: I18nText,
  utcOffsetMin: z.number().int(),
  slotMinutes: z.number().int(),
  /** Машин на один слот (из пропускной способности весовых). */
  slotCapacity: z.number().int(),
  weighbridgeCount: z.number().int(),
  /** Среднее время одного взвешивания, мин. */
  weighMinutes: z.number(),
  /** Насколько раньше слота можно въехать, мин. */
  earlyToleranceMin: z.number().int(),
  /** Льгота после конца слота, мин. */
  graceMin: z.number().int(),
  /** За сколько минут до слота вызывать с буфера. */
  callAheadMin: z.number().int(),
  /** Сколько ждать вызванную машину, мин. */
  callExpiryMin: z.number().int(),
  /** Порог вероятности опоздания для переноса. */
  pLateThreshold: z.number(),
  aiMode: z.enum(AI_MODES),
  /** Диспетчер приостановил автовызов на КПП: ИИ не вызывает машины, вызывает только диспетчер. */
  callsPaused: z.boolean(),
  workdayStart: z.string(),
  workdayEnd: z.string(),
  shifts: z.array(ShiftDTO),
  /** Показатели «до внедрения» из аудита — для сравнения. */
  baselineGateWaitMin: z.number(),
  baselineTrucksPerShift: z.number(),
  baselineHourly: z.array(z.number()),
  /** Телефон диспетчера — кнопка «Позвонить диспетчеру» на каждом экране водителя. */
  dispatcherPhone: z.string(),
  /** Резерв ёмкости под машины без записи, доля 0..1. */
  walkInReservePct: z.number(),
  /** Максимум автоматических переносов одного визита. */
  maxAutoMoves: z.number().int(),
  demoMode: z.boolean(),
  /** false — персонал входит по роли без PIN (задаёт сервер, STAFF_PIN=false). */
  staffPinRequired: z.boolean().optional(),
});
export type SettingsDTO = z.infer<typeof SettingsDTO>;

export const ClockDTO = z.object({
  now: Ms,
  /** Множитель скорости виртуального времени (1 — реальное). */
  speed: z.number(),
  paused: z.boolean(),
  /** Есть ли интернет у локального сервера (демо-переключатель). */
  online: z.boolean(),
  demo: z.boolean(),
});
export type ClockDTO = z.infer<typeof ClockDTO>;

export const StaffUserDTO = z.object({
  id: z.string(),
  role: z.enum(ROLES),
  name: z.string(),
});
export type StaffUserDTO = z.infer<typeof StaffUserDTO>;
