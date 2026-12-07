/**
 * Контракт HTTP API. Сервер валидирует тела/запросы этими схемами,
 * клиент получает типобезопасный вызов `api(endpoints.x, {...})`.
 *
 * Правила:
 *  - все пути начинаются с /api;
 *  - параметры пути — `:id`;
 *  - ошибки: HTTP 4xx/5xx и тело ApiErrorBody;
 *  - время — мс Unix; дата дня — 'YYYY-MM-DD' в часовом поясе завода.
 */
import { z } from 'zod';
import { DEMO_SCENARIOS, LANGS, QUEUE_MOVES, ROLES, VEHICLE_TYPES, type StaffRole } from './constants';
import {
  AiDecisionDTO,
  AlertDTO,
  ClockDTO,
  DriverDTO,
  DriverNotificationDTO,
  EtaDTO,
  FacilityDTO,
  GateStateDTO,
  HourlyPointDTO,
  KpiDTO,
  MaterialDTO,
  Ms,
  PlantPointDTO,
  PlateReadDTO,
  RouteDTO,
  ScaleStateDTO,
  SettingsDTO,
  SlotDTO,
  SmsDTO,
  StaffUserDTO,
  StockForecastDTO,
  SupplierDTO,
  VehicleDTO,
  VisitDTO,
  VisitEventDTO,
  WaybillDTO,
} from './dto';
import { SiteDTO } from './site';

export const ERROR_CODES = [
  'validation',
  'unauthorized',
  'forbidden',
  'not_found',
  'conflict',
  'slot_full',
  'invalid_transition',
  'invalid_plate',
  'invalid_phone',
  'invalid_code',
  'rate_limited',
  'demo_only',
  'internal',
] as const;
export type ErrorCode = (typeof ERROR_CODES)[number];

export const ApiErrorBody = z.object({
  error: z.object({
    code: z.enum(ERROR_CODES),
    message: z.string(),
    details: z.unknown().optional(),
  }),
});
export type ApiErrorBody = z.infer<typeof ApiErrorBody>;

/** Кто может вызывать эндпоинт. staff = dispatcher|manager|admin; gate/scale включают диспетчера и админа. */
export type Access = 'public' | 'driver' | 'staff' | 'gate' | 'scale' | 'any' | 'demo' | 'hardware';

export interface Endpoint {
  method: 'GET' | 'POST' | 'PATCH' | 'DELETE';
  path: `/api/${string}`;
  access: Access;
  body?: z.ZodType;
  query?: z.ZodType;
  res: z.ZodType;
}

const Empty = z.object({}).strict();
const Ok = z.object({ ok: z.literal(true) });
const Phone = z.string().min(5).max(32);
const PlateInput = z.string().min(4).max(16);
const DateStr = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

export const DashboardSnapshot = z.object({
  clock: ClockDTO,
  kpi: KpiDTO,
  visits: z.array(VisitDTO),
  alerts: z.array(AlertDTO),
  decisions: z.array(AiDecisionDTO),
  stock: z.array(StockForecastDTO),
  materials: z.array(MaterialDTO),
  gates: z.array(GateStateDTO),
  scales: z.array(ScaleStateDTO),
  slots: z.array(SlotDTO),
});
export type DashboardSnapshot = z.infer<typeof DashboardSnapshot>;

export const SupplierReportRow = z.object({
  supplierId: z.string(),
  name: z.string(),
  trips: z.number().int(),
  declaredKg: z.number(),
  netKg: z.number(),
  diffKg: z.number(),
  diffPct: z.number(),
  /** Текущее значение CUSUM по поставщику (в % от заявленного). */
  cusum: z.number(),
  flagged: z.boolean(),
  /** Оценка переплаты за период, ₸. */
  overpaymentKzt: z.number(),
});
export type SupplierReportRow = z.infer<typeof SupplierReportRow>;

export const ShiftReport = z.object({
  kpi: KpiDTO,
  hourly: z.array(HourlyPointDTO),
  visits: z.array(VisitDTO),
  suppliers: z.array(SupplierReportRow),
});
export type ShiftReport = z.infer<typeof ShiftReport>;

export const Bootstrap = z.object({
  settings: SettingsDTO,
  materials: z.array(MaterialDTO),
  points: z.array(PlantPointDTO),
  suppliers: z.array(SupplierDTO),
  routes: z.array(RouteDTO),
  clock: ClockDTO,
  gates: z.array(z.object({ id: z.string(), name: z.object({ ru: z.string(), kk: z.string(), en: z.string() }) })),
  scales: z.array(z.object({ id: z.string(), name: z.object({ ru: z.string(), kk: z.string(), en: z.string() }) })),
  /** Адреса сервера в локальной сети — для QR-кода приложения водителя. */
  lanUrls: z.array(z.string()),
  facilities: z.array(FacilityDTO),
  /** ГИС-слой площадки: здания, дороги, места стоянки, граф проездов. */
  site: SiteDTO,
});
export type Bootstrap = z.infer<typeof Bootstrap>;

export const IntegrationStatus = z.object({
  online: z.boolean(),
  sms: z.object({ channel: z.enum(['provider', 'gsm', 'sim']), queued: z.number().int(), sent: z.number().int() }),
  onec: z.object({ mode: z.enum(['http', 'file', 'mock']), queued: z.number().int(), sent: z.number().int(), lastSyncAt: Ms.nullable() }),
  traffic: z.object({ provider: z.string(), available: z.boolean() }),
  cameras: z.array(z.object({ id: z.string(), kind: z.string(), online: z.boolean() })),
  scales: z.array(z.object({ id: z.string(), kind: z.string(), online: z.boolean() })),
});
export type IntegrationStatus = z.infer<typeof IntegrationStatus>;

/** Кадр ANPR-камеры в вебхуке POST /api/hw/anpr — не больше 3 МБ (сервер проверяет и сам файл). */
export const ANPR_IMAGE_MAX_BYTES = 3 * 1024 * 1024;
/** Тот же предел в символах base64 (4 символа на каждые 3 байта) с запасом на префикс data:-ссылки. */
const ANPR_IMAGE_MAX_BASE64_CHARS = Math.ceil(ANPR_IMAGE_MAX_BYTES / 3) * 4 + 64;

export const endpoints = {
  // ── Общее ──
  bootstrap: { method: 'GET', path: '/api/bootstrap', access: 'public', res: Bootstrap },
  me: {
    method: 'GET',
    path: '/api/me',
    access: 'any',
    res: z.union([
      z.object({ kind: z.literal('driver'), driver: DriverDTO }),
      z.object({ kind: z.literal('staff'), user: StaffUserDTO }),
    ]),
  },

  // ── Вход ──
  authRequestCode: {
    method: 'POST',
    path: '/api/auth/driver/request-code',
    access: 'public',
    body: z.object({ phone: Phone }),
    res: z.object({ sent: z.boolean(), isNew: z.boolean(), demoCode: z.string().nullable() }),
  },
  authVerify: {
    method: 'POST',
    path: '/api/auth/driver/verify',
    access: 'public',
    body: z.object({
      phone: Phone,
      code: z.string().min(4).max(8),
      name: z.string().min(1).max(80).optional(),
      lang: z.enum(LANGS).optional(),
    }),
    res: z.object({ token: z.string(), driver: DriverDTO }),
  },
  authStaff: {
    method: 'POST',
    path: '/api/auth/staff',
    access: 'public',
    body: z.object({ role: z.enum(ROLES).exclude(['driver']), pin: z.string().max(12).optional() }),
    res: z.object({ token: z.string(), user: StaffUserDTO }),
  },

  // ── Водитель ──
  driverUpdateProfile: {
    method: 'PATCH',
    path: '/api/driver/profile',
    access: 'driver',
    body: z.object({ name: z.string().min(1).max(80).optional(), lang: z.enum(LANGS).optional() }),
    res: DriverDTO,
  },
  driverVehicles: { method: 'GET', path: '/api/driver/vehicles', access: 'driver', res: z.array(VehicleDTO) },
  driverAddVehicle: {
    method: 'POST',
    path: '/api/driver/vehicles',
    access: 'driver',
    body: z.object({ plate: PlateInput, type: z.enum(VEHICLE_TYPES) }),
    res: VehicleDTO,
  },
  driverWaybills: {
    method: 'GET',
    path: '/api/driver/waybills',
    access: 'driver',
    query: z.object({ plate: PlateInput }),
    res: z.array(WaybillDTO),
  },
  slots: {
    method: 'GET',
    path: '/api/slots',
    access: 'any',
    query: z.object({
      date: DateStr,
      materialId: z.string(),
      supplierId: z.string().optional(),
      lat: z.coerce.number().optional(),
      lon: z.coerce.number().optional(),
    }),
    res: z.object({ slots: z.array(SlotDTO), etaAt: Ms.nullable() }),
  },
  driverBook: {
    method: 'POST',
    path: '/api/driver/visits',
    access: 'driver',
    body: z.object({
      plate: PlateInput,
      materialId: z.string(),
      supplierId: z.string().nullable(),
      waybillId: z.string().nullable(),
      slotStart: Ms,
    }),
    res: VisitDTO,
  },
  driverCurrent: {
    method: 'GET',
    path: '/api/driver/visits/current',
    access: 'driver',
    res: z.object({ visit: VisitDTO.nullable(), upcoming: z.array(VisitDTO) }),
  },
  driverHistory: { method: 'GET', path: '/api/driver/visits', access: 'driver', res: z.array(VisitDTO) },
  /**
   * clientAt — когда водитель нажал (время завода по часам приложения). Нужно для действий,
   * отправленных из офлайн-очереди: выезд и «предупредил заранее» считаются по моменту нажатия.
   * Сервер принимает его только в разумных пределах (не в будущем и не старше 6 ч).
   */
  driverDepart: {
    method: 'POST',
    path: '/api/driver/visits/:id/depart',
    access: 'driver',
    body: z.object({ clientAt: Ms.optional() }),
    res: VisitDTO,
  },
  driverLocation: {
    method: 'POST',
    path: '/api/driver/visits/:id/location',
    access: 'driver',
    body: z.object({
      lat: z.number().min(-90).max(90),
      lon: z.number().min(-180).max(180),
      speedKmh: z.number().min(0).max(200).nullable().optional(),
      accuracyM: z.number().min(0).nullable().optional(),
    }),
    res: z.object({ eta: EtaDTO }),
  },
  driverDelay: {
    method: 'POST',
    path: '/api/driver/visits/:id/delay',
    access: 'driver',
    /** minutes: 15/30/60/120 или null — «не знаю». */
    body: z.object({ minutes: z.number().int().min(1).max(24 * 60).nullable(), clientAt: Ms.optional() }),
    res: z.object({ visit: VisitDTO, decision: AiDecisionDTO.nullable() }),
  },
  driverBreakdown: { method: 'POST', path: '/api/driver/visits/:id/breakdown', access: 'driver', body: Empty, res: VisitDTO },
  driverResume: {
    method: 'POST',
    path: '/api/driver/visits/:id/resume',
    access: 'driver',
    body: Empty,
    res: z.object({ visit: VisitDTO, decision: AiDecisionDTO.nullable() }),
  },
  driverAckCall: { method: 'POST', path: '/api/driver/visits/:id/ack-call', access: 'driver', body: Empty, res: VisitDTO },
  /** Подтверждение «Еду» по запросу за 2 ч до окна. */
  driverConfirm: { method: 'POST', path: '/api/driver/visits/:id/confirm', access: 'driver', body: Empty, res: VisitDTO },
  /** Ответ на предложение ИИ заехать раньше (решение со статусом offered). */
  driverOfferRespond: {
    method: 'POST',
    path: '/api/driver/visits/:id/offer',
    access: 'driver',
    body: z.object({ decisionId: z.string(), accept: z.boolean() }),
    res: z.object({ visit: VisitDTO, decision: AiDecisionDTO }),
  },
  /** Ответ на вопрос «Машина стоит — всё в порядке?». */
  driverStopCheck: {
    method: 'POST',
    path: '/api/driver/visits/:id/stop-check',
    access: 'driver',
    body: z.object({ answer: z.enum(['driving', 'breakdown', 'resting']) }),
    res: VisitDTO,
  },
  /** «Не согласен с весом» — назначить контрольное взвешивание. */
  driverDisputeWeight: {
    method: 'POST',
    path: '/api/driver/visits/:id/dispute-weight',
    access: 'driver',
    body: z.object({ comment: z.string().max(300).optional() }),
    res: VisitDTO,
  },
  /** Выбрать другой слот самому (вместо предложенного ИИ) — водитель сохраняет контроль. */
  driverReschedule: {
    method: 'POST',
    path: '/api/driver/visits/:id/reschedule',
    access: 'driver',
    body: z.object({ slotStart: Ms }),
    res: VisitDTO,
  },
  driverCancel: {
    method: 'POST',
    path: '/api/driver/visits/:id/cancel',
    access: 'driver',
    body: z.object({ reason: z.string().max(200).optional() }),
    res: VisitDTO,
  },
  driverNotifications: {
    method: 'GET',
    path: '/api/driver/notifications',
    access: 'driver',
    res: z.array(DriverNotificationDTO),
  },
  driverReadNotifications: {
    method: 'POST',
    path: '/api/driver/notifications/read',
    access: 'driver',
    body: z.object({ ids: z.array(z.string()) }),
    res: Ok,
  },

  // ── Диспетчер / руководитель ──
  snapshot: { method: 'GET', path: '/api/dashboard/snapshot', access: 'staff', res: DashboardSnapshot },
  visitsList: {
    method: 'GET',
    path: '/api/visits',
    access: 'staff',
    query: z.object({ date: DateStr.optional(), status: z.string().optional() }),
    res: z.array(VisitDTO),
  },
  visitDetail: {
    method: 'GET',
    path: '/api/visits/:id',
    access: 'staff',
    res: z.object({
      visit: VisitDTO,
      events: z.array(VisitEventDTO),
      plateReads: z.array(PlateReadDTO),
      decisions: z.array(AiDecisionDTO),
    }),
  },
  /** Запись по звонку (диспетчер) или оформление машины без записи прямо на КПП (охрана). */
  visitCreate: {
    method: 'POST',
    path: '/api/visits',
    access: 'gate',
    body: z.object({
      plate: PlateInput,
      phone: Phone,
      driverName: z.string().min(1).max(80),
      materialId: z.string(),
      supplierId: z.string().nullable(),
      waybillId: z.string().nullable(),
      slotStart: Ms.nullable(),
      channel: z.enum(['call', 'dispatcher', 'walk_in']),
    }),
    res: VisitDTO,
  },
  visitMove: {
    method: 'POST',
    path: '/api/visits/:id/move',
    access: 'staff',
    body: z.object({ slotStart: Ms }),
    res: VisitDTO,
  },
  visitCall: { method: 'POST', path: '/api/visits/:id/call', access: 'staff', body: Empty, res: VisitDTO },
  /** Отозвать вызов: машина возвращается на стоянку на своё место в очереди. */
  visitRecall: { method: 'POST', path: '/api/visits/:id/recall', access: 'staff', body: Empty, res: VisitDTO },
  /** Ручной порядок очереди: первым, выше, ниже или вернуть в общий порядок ИИ. */
  visitQueueMove: {
    method: 'POST',
    path: '/api/visits/:id/queue',
    access: 'staff',
    body: z.object({ move: z.enum(QUEUE_MOVES) }),
    res: VisitDTO,
  },
  /** Сбросить весь ручной порядок — очередь снова ведёт ИИ. */
  queueReset: { method: 'POST', path: '/api/queue/reset', access: 'staff', body: Empty, res: z.object({ unpinned: z.number().int() }) },
  visitHold: {
    method: 'POST',
    path: '/api/visits/:id/hold',
    access: 'gate',
    body: z.object({ reason: z.string().min(1).max(200) }),
    res: VisitDTO,
  },
  visitRelease: { method: 'POST', path: '/api/visits/:id/release', access: 'gate', body: Empty, res: VisitDTO },
  visitCancel: {
    method: 'POST',
    path: '/api/visits/:id/cancel',
    access: 'staff',
    body: z.object({ reason: z.string().max(200).optional() }),
    res: VisitDTO,
  },
  visitProcessingDone: {
    method: 'POST',
    path: '/api/visits/:id/processing-done',
    access: 'gate',
    body: Empty,
    res: VisitDTO,
  },
  alerts: {
    method: 'GET',
    path: '/api/alerts',
    access: 'staff',
    query: z.object({ status: z.enum(['open', 'ack', 'resolved', 'all']).optional() }),
    res: z.array(AlertDTO),
  },
  alertAck: { method: 'POST', path: '/api/alerts/:id/ack', access: 'staff', body: Empty, res: AlertDTO },
  alertResolve: { method: 'POST', path: '/api/alerts/:id/resolve', access: 'staff', body: Empty, res: AlertDTO },
  decisions: { method: 'GET', path: '/api/ai/decisions', access: 'staff', res: z.array(AiDecisionDTO) },
  decisionApply: { method: 'POST', path: '/api/ai/decisions/:id/apply', access: 'staff', body: Empty, res: AiDecisionDTO },
  decisionReject: { method: 'POST', path: '/api/ai/decisions/:id/reject', access: 'staff', body: Empty, res: AiDecisionDTO },
  decisionRevert: { method: 'POST', path: '/api/ai/decisions/:id/revert', access: 'staff', body: Empty, res: AiDecisionDTO },
  stockForecast: { method: 'GET', path: '/api/materials/forecast', access: 'staff', res: z.array(StockForecastDTO) },
  settingsGet: { method: 'GET', path: '/api/settings', access: 'staff', res: SettingsDTO },
  settingsPatch: {
    method: 'PATCH',
    path: '/api/settings',
    access: 'staff',
    body: SettingsDTO.partial(),
    res: SettingsDTO,
  },

  // ── КПП ──
  gateState: {
    method: 'GET',
    path: '/api/gates/:id',
    access: 'gate',
    res: z.object({ state: GateStateDTO, expected: z.array(VisitDTO), recentReads: z.array(PlateReadDTO) }),
  },
  gatePlateRead: {
    method: 'POST',
    path: '/api/gates/:id/plate-read',
    access: 'gate',
    body: z.object({
      raw: z.string().min(1).max(32),
      confidence: z.number().min(0).max(1),
      cameraId: z.string().optional(),
      source: z.enum(['camera', 'webcam', 'manual']),
    }),
    res: z.object({ read: PlateReadDTO, visit: VisitDTO.nullable() }),
  },
  gateConfirm: {
    method: 'POST',
    path: '/api/gates/:id/confirm',
    access: 'gate',
    body: z.object({
      readId: z.string(),
      visitId: z.string().nullable(),
      action: z.enum(['open', 'deny']),
    }),
    res: z.object({ read: PlateReadDTO, visit: VisitDTO.nullable() }),
  },
  gatePass: {
    method: 'POST',
    path: '/api/gates/:id/pass',
    access: 'gate',
    body: z.object({ passCode: z.string().min(4).max(64) }),
    res: z.object({ read: PlateReadDTO, visit: VisitDTO.nullable() }),
  },
  gateBarrier: {
    method: 'POST',
    path: '/api/gates/:id/barrier',
    access: 'gate',
    body: z.object({ action: z.enum(['open', 'close']) }),
    res: GateStateDTO,
  },

  // ── Весовая ──
  scaleState: {
    method: 'GET',
    path: '/api/scales/:id',
    access: 'scale',
    res: z.object({
      state: ScaleStateDTO,
      /** Машина, которая сейчас на платформе (груз, накладная), или null. */
      current: VisitDTO.nullable(),
      queue: z.array(VisitDTO),
      recent: z.array(VisitDTO),
      /**
       * Нерешённые тревоги этих весов (platform_beam, scale_offline): весовщику список тревог
       * не положен, а экран, открытый посреди сбоя, должен сразу сказать, куда ушла очередь.
       */
      alerts: z.array(AlertDTO),
    }),
  },
  scaleAssign: {
    method: 'POST',
    path: '/api/scales/:id/assign',
    access: 'scale',
    body: z.object({ visitId: z.string() }),
    res: ScaleStateDTO,
  },
  scaleCapture: {
    method: 'POST',
    path: '/api/scales/:id/capture',
    access: 'scale',
    body: z.object({ visitId: z.string(), manualKg: z.number().positive().nullable().optional() }),
    res: VisitDTO,
  },

  // ── Отчёты и интеграции ──
  reportShift: {
    method: 'GET',
    path: '/api/reports/shift',
    access: 'staff',
    query: z.object({ date: DateStr, shiftId: z.string().optional() }),
    res: ShiftReport,
  },
  integrationStatus: { method: 'GET', path: '/api/integration/status', access: 'staff', res: IntegrationStatus },

  // ── SMS ──
  smsList: {
    method: 'GET',
    path: '/api/sms',
    access: 'staff',
    query: z.object({ phone: z.string().optional() }),
    res: z.array(SmsDTO),
  },
  /** Вход SMS от GSM-модема / провайдера / демо-эмулятора кнопочного телефона. */
  smsInbound: {
    method: 'POST',
    path: '/api/sms/inbound',
    access: 'hardware',
    body: z.object({ phone: Phone, text: z.string().min(1).max(480) }),
    res: z.object({ reply: z.string().nullable() }),
  },

  // ── Оборудование (вебхуки от ANPR-камер / шлюзов) ──
  hwAnpr: {
    method: 'POST',
    path: '/api/hw/anpr',
    access: 'hardware',
    body: z.object({
      cameraId: z.string(),
      gateId: z.string().optional(),
      plate: z.string().min(1).max(32),
      confidence: z.number().min(0).max(1),
      /** Кадр события: ссылка камеры или JPEG/PNG в base64 (сервер сохранит его у себя, до 3 МБ). */
      imageUrl: z.string().url().optional(),
      imageBase64: z.string().max(ANPR_IMAGE_MAX_BASE64_CHARS, 'Snapshot is too large: the limit is 3 MB').optional(),
      /** Углы номера на кадре (TL, TR, BR, BL, px), если камера их отдаёт. */
      plateQuad: z.array(z.tuple([z.number(), z.number()])).length(4).optional(),
      imageWidth: z.number().int().positive().optional(),
      imageHeight: z.number().int().positive().optional(),
    }),
    res: z.object({ read: PlateReadDTO }),
  },

  // ── Демо-пульт ──
  demoClock: {
    method: 'POST',
    path: '/api/demo/clock',
    access: 'demo',
    body: z.object({
      speed: z.number().min(0.1).max(600).optional(),
      paused: z.boolean().optional(),
      jumpToMs: Ms.optional(),
    }),
    res: ClockDTO,
  },
  demoInternet: {
    method: 'POST',
    path: '/api/demo/internet',
    access: 'demo',
    body: z.object({ online: z.boolean() }),
    res: ClockDTO,
  },
  demoScenario: {
    method: 'POST',
    path: '/api/demo/scenario',
    access: 'demo',
    body: z.object({ scenario: z.enum(DEMO_SCENARIOS) }),
    res: z.object({ ok: z.boolean(), visitId: z.string().nullable(), plate: z.string().nullable() }),
  },
  demoReset: { method: 'POST', path: '/api/demo/reset', access: 'demo', body: Empty, res: Ok },
  /** Мгновенно «довезти» живой визит до стоянки у завода (для показа жюри). */
  demoArrive: { method: 'POST', path: '/api/demo/visits/:id/arrive', access: 'demo', body: Empty, res: VisitDTO },
} as const satisfies Record<string, Endpoint>;

export type Endpoints = typeof endpoints;
export type EndpointName = keyof Endpoints;
export type BodyOf<E extends Endpoint> = E['body'] extends z.ZodType ? z.input<E['body']> : undefined;
export type QueryOf<E extends Endpoint> = E['query'] extends z.ZodType ? z.input<E['query']> : undefined;
export type ResOf<E extends Endpoint> = z.infer<E['res']>;

// ───────────────────────────── Снимки ANPR-камер ─────────────────────────────

/**
 * Снимок, присланный ANPR-камерой и сохранённый сервером: GET /api/snapshots/<readId>.jpg.
 * Ответ — картинка (JPEG/PNG по содержимому), а не JSON, поэтому маршрут не в endpoints.
 * Тег <img> не умеет заголовки — токен принимается и из ?token= (snapshotSrc).
 */
export const SNAPSHOT_ROUTE = '/api/snapshots/:file' as const;
/** Кто видит снимки: охрана КПП, весовщик (кадр машины на платформе) и диспетчерская. */
export const SNAPSHOT_ROLES = ['gate', 'scale', 'dispatcher', 'manager', 'admin'] as const satisfies readonly StaffRole[];
const SNAPSHOT_SUFFIX = '.jpg';
/** Id распознавания в имени файла: только то, что выдаёт сервер, — никаких «..» и слэшей. */
const SNAPSHOT_READ_ID = /^[A-Za-z0-9_-]{1,64}$/;

/** Путь снимка распознавания: '/api/snapshots/pr_abc.jpg'. */
export function snapshotPath(readId: string): string {
  if (!SNAPSHOT_READ_ID.test(readId)) throw new Error(`Invalid plate read id for a snapshot: ${readId}`);
  return `/api/snapshots/${readId}${SNAPSHOT_SUFFIX}`;
}

/** Id распознавания из имени файла «<readId>.jpg»; null — имя не наше (в том числе попытка выйти из папки). */
export function snapshotReadId(fileName: string): string | null {
  if (!fileName.endsWith(SNAPSHOT_SUFFIX)) return null;
  const id = fileName.slice(0, -SNAPSHOT_SUFFIX.length);
  return SNAPSHOT_READ_ID.test(id) ? id : null;
}

/** Адрес снимка для <img>: к пути из CameraSnapshotDTO.url добавляется ?token=. Чужие ссылки камер — как есть. */
export function snapshotSrc(url: string, token: string | null): string {
  if (token === null || !url.startsWith('/api/snapshots/')) return url;
  return `${url}${url.includes('?') ? '&' : '?'}token=${encodeURIComponent(token)}`;
}

/** Подставляет параметры в путь: '/api/visits/:id' + {id:'x'} → '/api/visits/x'. */
export function buildPath(path: string, params?: Record<string, string>): string {
  return path.replace(/:([a-zA-Z]+)/g, (_, key: string) => {
    const v = params?.[key];
    if (v === undefined) throw new Error(`Missing path param :${key} for ${path}`);
    return encodeURIComponent(v);
  });
}
