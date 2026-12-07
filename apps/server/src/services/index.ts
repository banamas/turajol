/**
 * Сборка сервисов. Единственное место, где сервисы знакомятся друг с другом (внедрение через
 * конструкторы, без глобальных синглтонов). Результат — объект Services: его используют HTTP-слой,
 * фоновые задачи и демо-симулятор (только публичные методы — как настоящие водители и железо).
 */
import type { SiteDTO } from '@tz/shared';
import { SimSmsGateway, type Adapters } from '../adapters';
import type { Clock } from '../core/clock';
import type { EventBus } from '../core/event-bus';
import type { RootDb } from '../db/client';
import { demoSite } from '../db/seed/site/layout';
import { DEFAULT_PARAMS, type DomainParams } from '../domain/params';
import { AlertService } from './alerts';
import { AuthService, resolveTokenSecret } from './auth';
import { BookingService } from './booking';
import { BootstrapService } from './bootstrap';
import { ClockService, type ClockControls } from './clock';
import { CompletionService } from './completion';
import { UnitOfWork, type Logger, type ServiceContext } from './context';
import { DecisionLog } from './decisions';
import { DemoService } from './demo';
import { DispatchService } from './dispatch';
import { DriverService } from './driver';
import { EtaModels } from './eta-models';
import { GateService } from './gate';
import { IntegrationService } from './integration';
import { NotificationService } from './notifications';
import { PlanActions } from './plan-actions';
import { PlannerService } from './planner';
import { ReminderService } from './reminders';
import { ReportService } from './reports';
import { SettingsService } from './settings';
import { SmsService } from './sms';
import { SmsCommandService } from './sms-commands';
import { SnapshotStore } from './snapshots';
import { StockService } from './stock';
import { TrackingService } from './tracking';
import { VisitStore } from './visit-store';
import { WeighingService } from './weighing';

export type ServiceAdapters = Pick<
  Adapters,
  'connectivity' | 'cameras' | 'barriers' | 'scales' | 'sms' | 'traffic' | 'onec'
>;

export interface ServicesConfig {
  readonly demo: boolean;
  /** Режим показа: модель завода фоном, но PIN, настоящие SMS и интерфейс без демо-элементов. */
  readonly showcase?: boolean;
  /** false — вход персонала без PIN (STAFF_PIN=false). */
  readonly staffPin?: boolean;
  /** Пусто — секрет генерируется и хранится в БД. */
  readonly tokenSecret: string;
  readonly port: number;
  /** Начало демо-дня по заводу («07:40») и скорость часов после сброса. */
  readonly demoStart: string;
  readonly demoSpeed: number;
}

export interface ServicesDeps {
  readonly db: RootDb;
  readonly clock: Clock;
  /** Управление виртуальными часами (демо); null — часы только читаются. */
  readonly clockControls: ClockControls | null;
  readonly bus: EventBus;
  readonly log: Logger;
  readonly adapters: ServiceAdapters;
  readonly config: ServicesConfig;
  readonly params?: DomainParams;
  /** ГИС-слой площадки (генплан в WGS 84); по умолчанию — демо-завод у трассы KAZ01. */
  readonly site?: SiteDTO;
  readonly realNow?: () => number;
  /** Время физики весов (по умолчанию = realNow). */
  readonly physicsNow?: () => number;
  /** Мгновенный пересчёт плана по событиям (по умолчанию включён; в тестах — выключают). */
  readonly reactivePlanner?: boolean;
  /** Вызывается при сбросе демо (перезапуск расписания фоновых задач). */
  readonly onDemoReset?: () => void;
  /** Папка снимков ANPR-камер (<DATA_DIR>/snapshots); нет — снимки камер не сохраняются. */
  readonly snapshotDir?: string | null;
}

export interface Services {
  readonly ctx: ServiceContext;
  readonly settings: SettingsService;
  readonly auth: AuthService;
  readonly alerts: AlertService;
  readonly sms: SmsService;
  readonly notifications: NotificationService;
  readonly stock: StockService;
  readonly eta: EtaModels;
  readonly visits: VisitStore;
  readonly decisions: DecisionLog;
  readonly booking: BookingService;
  readonly tracking: TrackingService;
  readonly actions: PlanActions;
  readonly planner: PlannerService;
  readonly reminders: ReminderService;
  readonly weighing: WeighingService;
  readonly integration: IntegrationService;
  readonly completion: CompletionService;
  readonly gate: GateService;
  readonly driver: DriverService;
  readonly dispatch: DispatchService;
  readonly reports: ReportService;
  readonly smsCommands: SmsCommandService;
  readonly clock: ClockService;
  readonly demo: DemoService;
  readonly bootstrap: BootstrapService;
  /** PIN персонала вне демо, подписки на оборудование и рассылка часов. */
  start(): void;
  stop(): void;
}

export function createServices(deps: ServicesDeps): Services {
  const { adapters, config } = deps;
  const ctx: ServiceContext = {
    db: deps.db,
    clock: deps.clock,
    realNow: deps.realNow ?? Date.now,
    physicsNow: deps.physicsNow ?? deps.realNow ?? Date.now,
    timeScale: () => {
      const state = deps.clockControls?.state();
      return state && !state.paused ? state.speed : 1;
    },
    bus: deps.bus,
    log: deps.log,
    params: deps.params ?? DEFAULT_PARAMS,
    uow: new UnitOfWork(deps.db, deps.log),
    demo: config.demo,
    showcase: config.showcase ?? false,
    staffPin: config.staffPin ?? true,
  };

  const settings = new SettingsService(ctx);
  const alerts = new AlertService(ctx);
  // Настоящий SMS-шлюз в демо: водителям модели завода (вымышленные номера) SMS не уходят — только живым.
  const modelSms = config.demo && adapters.sms.kind !== 'sim' ? new SimSmsGateway(adapters.connectivity, deps.clock) : null;
  const sms = new SmsService(ctx, adapters.sms, modelSms);
  const notifications = new NotificationService(ctx, sms, settings);
  const auth = new AuthService(ctx, sms, notifications, resolveTokenSecret(deps.db, config.tokenSecret));
  const stock = new StockService(ctx, alerts);
  const site = deps.site ?? demoSite();
  const eta = new EtaModels(ctx, settings, adapters.traffic, site);
  const visits = new VisitStore(ctx, settings, stock, site.slots.parking.length);
  const decisions = new DecisionLog(ctx);
  const booking = new BookingService(ctx, settings, visits, stock, eta, notifications, decisions);
  const tracking = new TrackingService(ctx, settings, visits, eta, alerts, notifications);
  const actions = new PlanActions(ctx, settings, visits, notifications, alerts, decisions);
  const weighing = new WeighingService(ctx, visits, alerts, notifications, stock, adapters.scales);
  const planner = new PlannerService(ctx, settings, visits, stock, tracking, booking, actions, decisions, notifications, {
    reactive: deps.reactivePlanner ?? true,
    bridgeIds: () => weighing.scaleIds(),
  });
  const reminders = new ReminderService(ctx, visits, notifications, eta);
  const integration = new IntegrationService(ctx, settings, sms, adapters);
  const completion = new CompletionService(ctx, settings, visits, notifications, integration);
  const snapshots = new SnapshotStore(deps.snapshotDir ?? null, deps.log);
  const gate = new GateService(
    ctx,
    settings,
    visits,
    alerts,
    notifications,
    weighing,
    adapters.barriers,
    adapters.cameras,
    snapshots,
  );
  const driver = new DriverService(ctx, visits, booking, tracking, planner, weighing, alerts, notifications);
  const dispatch = new DispatchService(ctx, settings, visits, booking, gate, weighing, completion, planner, decisions, notifications);
  const clock = new ClockService(deps.clock, deps.clockControls, adapters.connectivity, deps.bus, config.demo);
  const reports = new ReportService(ctx, settings, visits, stock, booking, gate, weighing, alerts, decisions, clock);
  const smsCommands = new SmsCommandService(ctx, settings, sms, notifications, visits, booking, driver);
  const demo = new DemoService(ctx, settings, clock, adapters.connectivity, visits, tracking, {
    startAt: config.demoStart,
    speed: config.demoSpeed,
    onReset: deps.onDemoReset,
  });
  const bootstrap = new BootstrapService(ctx, settings, clock, {
    port: config.port,
    gateIds: [...adapters.barriers.keys()],
    scaleIds: weighing.scaleIds(),
    site,
  });

  return {
    ctx,
    settings,
    auth,
    alerts,
    sms,
    notifications,
    stock,
    eta,
    visits,
    decisions,
    booking,
    tracking,
    actions,
    planner,
    reminders,
    weighing,
    integration,
    completion,
    gate,
    driver,
    dispatch,
    reports,
    smsCommands,
    clock,
    demo,
    bootstrap,
    start() {
      auth.provisionStaffPins();
      weighing.start();
      gate.start();
      clock.start();
    },
    stop() {
      clock.stop();
      gate.stop();
      weighing.stop();
    },
  };
}

export type { Actor, Logger, ServiceContext } from './context';
export { AI_ACTOR, SIM_ACTOR, SYSTEM_ACTOR } from './context';
export type { ClockControls } from './clock';
export type { DemoScenarioResult, DemoScenarioRunner } from './demo';
export type { Principal } from './auth';
export { CALL_ACK_CAUSE } from './driver';
