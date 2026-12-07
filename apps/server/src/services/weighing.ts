/**
 * Весовая: поток показаний терминалов → детектор стабилизации (domain/weight) → автоматическая
 * фиксация веса машины, которая сейчас на платформе. Оператор ничего не вводит; ручной ввод —
 * только как запасной путь и всегда с тревогой manual_weight.
 *
 * Шаги визита на весах:
 *   at_gate    → первое взвешивание → weigh_in → съехал с платформы → processing (разгрузка/погрузка);
 *   processing + назначена весовая («разгрузка завершена») → второе → weigh_out (или hold при critical);
 *   hold + запрос водителя → контрольное взвешивание.
 * Окно стабилизации — в реальном времени: колебания платформы не ускоряются вместе с демо-часами.
 *
 * Датчики платформы (если терминал их отдаёт): пока перекрыт ИК-луч въезда или выезда, вес не
 * фиксируется ни автоматически, ни кнопкой без ручного ввода — машина стоит не целиком (известная
 * схема обмана «ось мимо весов»). Стоит так дольше ~20 с физики — тревога platform_beam весовщику
 * и подсказка водителю «встаньте на платформу целиком»; луч освободился — тревога закрывается сама.
 * Светофор въезда зелёный, когда платформа пуста, ноль в норме и связь есть; светофор выезда —
 * когда вес машины зафиксирован. Почему вес сейчас не записывается — ScaleStateDTO.captureBlock.
 *
 * Связь с терминалом пропала: машины этой очереди, ещё не стоящие на платформе, направляются на
 * работающие весы (водителю — уведомление, куда ехать), диспетчеру — тревога scale_offline.
 * Связь вернулась — тревога закрывается, машина на платформе взвешивается как обычно.
 */
import type {
  AlertDTO,
  CaptureBlockReason,
  PlatformBeam,
  ScaleSensorsDTO,
  ScaleStateDTO,
  VisitDTO,
} from '@tz/shared';
import { isOnSiteStatus } from '@tz/shared';
import type { ScaleReading, ScaleTerminal, Unsubscribe } from '../adapters';
import { AppError, conflict, notFound } from '../core/errors';
import { pointName } from '../db/mappers';
import {
  materialsRepo,
  pointsRepo,
  supplierStatsRepo,
  vehiclesRepo,
  visitsRepo,
  waybillsRepo,
  weighingsRepo,
} from '../db/repos';
import type { VisitRow } from '../db/types';
import { detectStableWeight, needsReweigh, type ScaleSample, type StabilityResult } from '../domain/weight';
import { alertKey, type AlertService } from './alerts';
import { SYSTEM_ACTOR, actorLabel, type Actor, type ServiceContext } from './context';
import type { NotificationService } from './notifications';
import { lastWeighedOnScale } from './queries';
import type { StockService } from './stock';
import type { VisitStore } from './visit-store';
import { evaluateWeights } from './weight-check';

export type WeighStep = 'first' | 'second' | 'control';

/** Почему вес сейчас нельзя зафиксировать по терминалу (контракт — CAPTURE_BLOCK_REASONS в @tz/shared). */
export type { CaptureBlockReason };

/** Публикация живого веса — не чаще 4 раз в секунду на весы (SSE 'scale'). */
const PUBLISH_INTERVAL_MS = 250;
/**
 * Ничего видимого не изменилось (вес, устойчивость, машина, лучи, светофоры) — состояние всё равно
 * переотправляется раз в 2 с: нагрузки по ячейкам на схеме платформы обновляются, клиент видит, что
 * поток жив. Без этого экраны перерисовывались бы ~4 раза в секунду одним и тем же.
 */
const PUBLISH_HEARTBEAT_MS = 2_000;
/** Буфер отсчётов для детектора: окно 3 с + удержание 2 с с запасом. */
const SAMPLE_BUFFER_MS = 8_000;
/** Платформа пуста столько реального времени — машина съехала. */
const EXIT_EMPTY_MS = 1_000;
/**
 * На платформе что-то стоит (машина заезжает или стоит), кг. Ниже порога «есть груз» (minLoadKg):
 * при обрыве связи важно не отправить на другие весы машину, которая уже въезжает на эти.
 */
const PLATFORM_OCCUPIED_KG = 200;

interface ScaleRuntime {
  readonly id: string;
  readonly terminal: ScaleTerminal;
  samples: ScaleSample[];
  last: ScaleReading | null;
  stability: StabilityResult | null;
  lastPublishedReal: number;
  /** Видимая часть последнего отправленного состояния (publishedKey); null — ещё не отправляли. */
  lastPublishedKey: string | null;
  /**
   * Вес визита уже зафиксирован (captured) или автофиксация не удалась — ждём, пока машина съедет,
   * прежде чем взвешивать следующую.
   */
  awaitingExit: { visitId: string; step: WeighStep; captured: boolean } | null;
  emptySinceReal: number | null;
  /** Оператор явно указал, кто на платформе («Назначить на весы»). */
  pinnedVisitId: string | null;
  /** Последняя проверка нуля пустой платформы (держится, пока на платформе машина). */
  zeroOk: boolean;
  /** Автофиксация придержана перекрытым лучом — в журнал один раз на случай. */
  heldByBeam: boolean;
  /** С какого момента физики машина стоит с перекрытым лучом, а вес не записан; null — не стоит. */
  beamSince: number | null;
  /** Открытая тревога «колесо на краю» по этой платформе (ключ дедупликации); null — нет. */
  beamAlertKey: string | null;
  /** Тревогу не удалось записать — следующая попытка не раньше этого момента физики (0 — без паузы). */
  beamAlertRetryAt: number;
}

export class WeighingService {
  private readonly runtimes = new Map<string, ScaleRuntime>();
  private readonly unsubscribes: Unsubscribe[] = [];
  /** Очередь на каждой весовой; сбрасывается при любом изменении визитов. */
  private queueCache: Map<string, VisitRow[]> | null = null;
  private names: Map<string, ScaleStateDTO['name']> | null = null;

  constructor(
    private readonly ctx: ServiceContext,
    private readonly visits: VisitStore,
    private readonly alerts: AlertService,
    private readonly notifications: NotificationService,
    private readonly stock: StockService,
    scales: ReadonlyMap<string, ScaleTerminal>,
  ) {
    for (const [id, terminal] of scales) {
      this.runtimes.set(id, {
        id,
        terminal,
        samples: [],
        last: terminal.latest(),
        stability: null,
        lastPublishedReal: 0,
        lastPublishedKey: null,
        awaitingExit: null,
        emptySinceReal: null,
        pinnedVisitId: null,
        zeroOk: true,
        heldByBeam: false,
        beamSince: null,
        beamAlertKey: null,
        beamAlertRetryAt: 0,
      });
    }
    ctx.bus.on('visit.changed', () => {
      this.queueCache = null;
    });
    ctx.bus.on('demo.reset', () => this.reset());
  }

  /** Подписаться на терминалы. Отдельно от конструктора: тесты могут работать без потока. */
  start(): void {
    for (const rt of this.runtimes.values()) {
      this.unsubscribes.push(rt.terminal.onReading((reading) => this.onReading(rt, reading)));
      this.unsubscribes.push(rt.terminal.onOnlineChange((online) => this.onLinkChange(rt, online)));
      // Тревога о связи, оставшаяся с прошлого запуска, закрывается, если терминал уже на связи.
      if (rt.terminal.isOnline()) this.alerts.resolveByKey(alertKey('scale_offline', rt.id));
      // «Колесо на краю» с прошлого запуска: ключ тревоги после перезапуска не помним, и сама она
      // уже не закрылась бы. Луч всё ещё перекрыт — watchBeam поднимет её заново через ~20 с.
      this.alerts.resolveByKeyPrefix(beamAlertPrefix(rt.id));
    }
  }

  stop(): void {
    for (const off of this.unsubscribes.splice(0)) off();
  }

  scaleIds(): string[] {
    return [...this.runtimes.keys()];
  }

  /** На какой весовой ждут визит (для симулятора: куда ехать машине). */
  assignedScaleOf(visitId: string): string | null {
    return this.visits.find(visitId)?.weighbridgeId ?? null;
  }

  /** Весовая с самой короткой очередью (из работающих) — для въезда и второго взвешивания. */
  leastLoadedBridge(prefer: { avoid?: string | null } = {}): string | null {
    const counts = this.queues();
    const candidates = [...this.runtimes.values()].sort((a, b) => {
      const online = Number(b.terminal.isOnline()) - Number(a.terminal.isOnline());
      const avoid = Number(a.id === prefer.avoid) - Number(b.id === prefer.avoid);
      const load = (counts.get(a.id)?.length ?? 0) - (counts.get(b.id)?.length ?? 0);
      return online || avoid || load || a.id.localeCompare(b.id);
    });
    return candidates[0]?.id ?? null;
  }

  state(scaleId: string): ScaleStateDTO {
    return this.stateOf(this.runtime(scaleId));
  }

  states(): ScaleStateDTO[] {
    return [...this.runtimes.values()].map((rt) => this.stateOf(rt));
  }

  overview(scaleId: string): {
    state: ScaleStateDTO;
    current: VisitDTO | null;
    queue: VisitDTO[];
    recent: VisitDTO[];
    alerts: AlertDTO[];
  } {
    const rt = this.runtime(scaleId);
    const state = this.stateOf(rt);
    const recentIds = lastWeighedOnScale(this.ctx.db, scaleId, 10);
    const recent = visitsRepo.listByIds(this.ctx.db, recentIds);
    const order = new Map(recentIds.map((id, i) => [id, i]));
    recent.sort((a, b) => (order.get(a.id) ?? 0) - (order.get(b.id) ?? 0));
    const currentRows = state.visitId ? visitsRepo.listByIds(this.ctx.db, [state.visitId]) : [];
    return {
      state,
      current: this.visits.dtos(currentRows)[0] ?? null,
      queue: this.visits.dtos(this.queue(scaleId)),
      recent: this.visits.dtos(recent),
      alerts: this.openAlerts(scaleId),
    };
  }

  /**
   * Нерешённые тревоги этих весов (колесо на краю, нет связи) — для экрана весовой: открытый посреди
   * сбоя, он сразу говорит, отправлена ли подсказка водителю и куда ушла очередь (событий из прошлого
   * поток SSE не повторяет, а общий список тревог весовщику не положен).
   */
  private openAlerts(scaleId: string): AlertDTO[] {
    return this.alerts
      .list('open')
      .filter(
        (alert) =>
          (alert.type === 'platform_beam' || alert.type === 'scale_offline') &&
          alert.params.scaleId === scaleId,
      );
  }

  /** Оператор: «эта машина сейчас на весах №…». */
  assign(scaleId: string, visitId: string, actor: Actor): ScaleStateDTO {
    const rt = this.runtime(scaleId);
    const visit = this.visits.get(visitId);
    if (stepOf(visit) === null) {
      throw conflict('This truck is not waiting for a weighing', { status: visit.status });
    }
    if (visit.weighbridgeId !== scaleId) {
      this.visits.update(visitId, { weighbridgeId: scaleId }, { actor, cause: 'scale.assign', data: { scaleId } }, 'scale_assigned');
    }
    rt.pinnedVisitId = visitId;
    rt.awaitingExit = null;
    this.queueCache = null;
    this.publish(rt, true);
    return this.stateOf(rt);
  }

  /**
   * Зафиксировать вес. manualKg — ручной ввод оператора (терминал не стабилизировался или неисправен);
   * без него берётся устойчивый вес с терминала.
   */
  capture(scaleId: string, visitId: string, manualKg: number | null, actor: Actor): VisitRow {
    const rt = this.runtime(scaleId);
    const visit = this.visits.get(visitId);
    const step = stepOf(visit);
    if (step === null) throw conflict('This truck is not waiting for a weighing', { status: visit.status });
    if (manualKg === null && beamsBlocked(rt.last)) {
      throw conflict('The truck is not fully on the platform: an IR beam is blocked', {
        scaleId,
        reason: 'beam_blocked' satisfies CaptureBlockReason,
        entryBeamBlocked: rt.last?.platform?.entryBeamBlocked ?? false,
        exitBeamBlocked: rt.last?.platform?.exitBeamBlocked ?? false,
      });
    }
    const stableKg = rt.stability?.stable ? rt.stability.kg : null;
    const kg = manualKg ?? stableKg;
    if (kg === null) throw conflict('Weight is not stable yet', { scaleId, reason: rt.stability?.reason ?? 'no_samples' });
    return this.record(rt, visit, step, kg, manualKg !== null, actor);
  }

  /**
   * Почему вес на этих весах сейчас не фиксируется по терминалу; null — ничто не мешает или
   * записывать нечего (платформа пуста, вес машины уже записан).
   */
  captureBlockReason(scaleId: string): CaptureBlockReason | null {
    return this.captureBlockOf(this.runtime(scaleId));
  }

  /** «Разгрузка/погрузка завершена»: назначить весовую для второго взвешивания. */
  readyForSecondWeighing(visitId: string, actor: Actor): VisitRow {
    return this.ctx.uow.run(() => {
      let visit = this.visits.get(visitId);
      if (visit.status === 'weigh_in') visit = this.startProcessing(visit, actor);
      if (visit.status !== 'processing') {
        throw new AppError('invalid_transition', 'Processing can be finished only after the first weighing', {
          status: visit.status,
        });
      }
      const bridge = this.leastLoadedBridge({});
      return this.visits.update(
        visitId,
        { weighbridgeId: bridge, pointId: bridge },
        { actor, cause: 'processing_done', data: { weighbridgeId: bridge } },
        'processing_done',
      );
    });
  }

  /** «Не согласен с весом»: машину не выпускаем, контрольное взвешивание на другой весовой. */
  requestControlWeighing(visitId: string, comment: string | null, actor: Actor): VisitRow {
    return this.ctx.uow.run(() => {
      const visit = this.visits.get(visitId);
      if (visit.weigh2At === null || (visit.status !== 'weigh_out' && visit.status !== 'hold')) {
        throw conflict('Control weighing is possible after the second weighing and before leaving the plant', {
          status: visit.status,
        });
      }
      const lastScale = weighingsRepo.listByVisit(this.ctx.db, visitId).at(-1)?.scaleId ?? null;
      const bridge = this.leastLoadedBridge({ avoid: lastScale });
      const fields = { reweighRequestedAt: this.ctx.clock.now(), weighbridgeId: bridge, pointId: bridge };
      const change = { actor, cause: 'dispute_weight', data: { comment, weighbridgeId: bridge } };
      const row =
        visit.status === 'hold'
          ? this.visits.update(visitId, fields, change, 'reweigh_requested')
          : this.visits.transition(visitId, 'hold', { ...fields, holdReason: 'reweigh_request' }, change);
      this.alerts.raise({
        type: 'reweigh_request',
        severity: 'warning',
        visitId,
        plate: visit.plate,
        materialId: visit.materialId,
        supplierId: visit.supplierId,
        params: { netKg: visit.netKg, verdict: visit.verdict, comment, weighbridgeId: bridge },
      });
      this.notifications.notify(visit.driverId, visitId, 'reweigh_scheduled', { weighbridgeId: bridge });
      return row;
    });
  }

  // ───────────────────────────── Поток показаний ─────────────────────────────

  private onReading(rt: ScaleRuntime, reading: ScaleReading): void {
    const real = this.ctx.physicsNow();
    const beamsChanged = beamsKey(rt.last) !== beamsKey(reading);
    rt.last = reading;
    // Лучи сменились — машина сдвинулась (съехала с края, заехала целиком): прежние отсчёты — не вес
    // машины целиком. Окно стабилизации собирается заново, иначе устойчивый заниженный вес «колеса на краю»
    // записался бы в первые же 100 мс после того, как луч освободился, пока нагрузка ещё нарастает.
    // Пока луч перекрыт, отсчёты копятся как обычно: holdForBeam должен видеть, что вес устоялся.
    if (beamsChanged) rt.samples = [];
    rt.samples.push({ at: real, kg: reading.kg, terminalStable: reading.terminalStable });
    while (rt.samples.length > 0 && rt.samples[0]!.at < real - SAMPLE_BUFFER_MS) rt.samples.shift();
    rt.stability = detectStableWeight(rt.samples, this.ctx.params.weight);
    this.trackZero(rt, reading);
    this.watchBeam(rt, reading, real);

    const blocked = beamsBlocked(reading);
    if (!blocked) rt.heldByBeam = false;
    if (rt.awaitingExit) this.watchExit(rt, reading, real);
    else if (rt.stability.stable && rt.stability.kg !== null) {
      if (blocked) this.holdForBeam(rt);
      else this.autoCapture(rt, rt.stability.kg);
    }
    // Смена лучей — сразу на экран весовщика, не дожидаясь очередной публикации живого веса.
    this.publish(rt, beamsChanged);
  }

  /** Вес устойчив, но машина стоит не целиком: не фиксируем и один раз пишем в журнал почему. */
  private holdForBeam(rt: ScaleRuntime): void {
    if (rt.heldByBeam) return;
    rt.heldByBeam = true;
    this.ctx.log.warn(
      { scaleId: rt.id, visitId: this.current(rt)?.id ?? null, reason: 'beam_blocked' satisfies CaptureBlockReason },
      'auto capture held: platform IR beam is blocked',
    );
  }

  /**
   * Колесо на краю: машина стоит на платформе с перекрытым лучом, а вес ещё не записан. Дольше
   * beamAlertMs физики — тревога весовщику и подсказка водителю; луч освободился (или машина
   * съехала) — тревога закрывается сама.
   */
  private watchBeam(rt: ScaleRuntime, reading: ScaleReading, real: number): void {
    const beam = blockedBeam(reading);
    const waiting =
      beam !== null && reading.kg >= this.ctx.params.weight.minLoadKg && rt.awaitingExit?.captured !== true;
    if (!waiting) {
      rt.beamSince = null;
      rt.beamAlertRetryAt = 0;
      this.closeBeamAlert(rt);
      return;
    }
    rt.beamSince ??= real;
    if (rt.beamAlertKey !== null || real < rt.beamAlertRetryAt) return;
    if (real - rt.beamSince < this.ctx.params.weight.beamAlertMs) return;
    this.openBeamAlert(rt, beam, reading.kg, real);
  }

  /**
   * Тревога весовщику (кто на платформе и какой луч) и подсказка водителю — что сделать. Ключ
   * запоминается только после записи: не удалось — повторим через beamAlertMs, а не молчим до
   * конца случая.
   */
  private openBeamAlert(rt: ScaleRuntime, beam: PlatformBeam, kg: number, real: number): void {
    const visit = this.current(rt);
    const key = `${beamAlertPrefix(rt.id)}${visit?.id ?? 'unknown'}`;
    const blockedMs = real - (rt.beamSince ?? real);
    try {
      this.ctx.uow.run(() => {
        this.alerts.raise({
          type: 'platform_beam',
          severity: 'warning',
          visitId: visit?.id ?? null,
          plate: visit?.plate ?? null,
          materialId: visit?.materialId ?? null,
          dedupeKey: key,
          params: {
            scaleId: rt.id,
            beam,
            kg,
            blockedSec: Math.round(blockedMs / 1_000),
            driverNotified: visit !== null,
          },
        });
        // Луч въезда — задние колёса на краю: проехать вперёд; луч выезда — передние за краем: сдать назад.
        if (visit) {
          this.notifications.notify(visit.driverId, visit.id, 'platform_beam', {
            scaleId: rt.id,
            beam,
            move: beam === 'entry' ? 'forward' : 'back',
          });
        }
      });
      rt.beamAlertKey = key;
    } catch (err) {
      this.ctx.log.error({ err, scaleId: rt.id, visitId: visit?.id ?? null }, 'platform beam alert failed');
      // Следующая попытка — через beamAlertMs, а не на каждом показании (10 раз в секунду).
      rt.beamAlertRetryAt = real + this.ctx.params.weight.beamAlertMs;
    }
  }

  private closeBeamAlert(rt: ScaleRuntime): void {
    const key = rt.beamAlertKey;
    if (key === null) return;
    rt.beamAlertKey = null;
    this.alerts.resolveByKey(key);
  }

  // ───────────────────────────── Связь с терминалом ─────────────────────────────

  private onLinkChange(rt: ScaleRuntime, online: boolean): void {
    try {
      if (online) this.alerts.resolveByKey(alertKey('scale_offline', rt.id));
      else this.rerouteFromOffline(rt);
    } catch (err) {
      this.ctx.log.error({ err, scaleId: rt.id, online }, 'scale link change handling failed');
    }
    this.publish(rt, true);
  }

  /**
   * Весы без связи: вес на них не записать. Машины их очереди, которые ещё не на платформе, —
   * на работающие весы (водителю — куда ехать). Машина на платформе остаётся: её взвесят, когда
   * связь вернётся (или весовщик введёт вес вручную). Если её вес уже записан и она только съезжает,
   * в тревоге её нет: ни ждать связи, ни вводить вес вручную для неё не нужно.
   */
  private rerouteFromOffline(rt: ScaleRuntime): void {
    const target = this.leastLoadedBridge({ avoid: rt.id });
    const to = target !== null && target !== rt.id && this.runtime(target).terminal.isOnline() ? target : null;
    const weighed = rt.awaitingExit?.captured === true;
    const onPlatform = !weighed && this.platformOccupied(rt) ? this.current(rt) : null;
    const moved = this.ctx.uow.run(() => {
      const waiting = to === null ? [] : this.queue(rt.id).filter((v) => v.id !== onPlatform?.id);
      const rows = to === null ? [] : waiting.map((v) => this.moveToBridge(rt, v, to));
      this.alerts.raise({
        type: 'scale_offline',
        severity: 'critical',
        dedupeKey: alertKey('scale_offline', rt.id),
        visitId: onPlatform?.id ?? null,
        plate: onPlatform?.plate ?? null,
        params: { scaleId: rt.id, toScaleId: to, rerouted: rows.length, onPlatformPlate: onPlatform?.plate ?? null },
      });
      return rows;
    });
    this.ctx.log.warn(
      { scaleId: rt.id, toScaleId: to, rerouted: moved.map((v) => v.id), onPlatform: onPlatform?.id ?? null },
      'scale terminal offline: queue rerouted',
    );
  }

  private moveToBridge(rt: ScaleRuntime, visit: VisitRow, to: string): VisitRow {
    if (rt.pinnedVisitId === visit.id) rt.pinnedVisitId = null;
    // На КПП точка визита — ворота; весами она становится только при втором взвешивании.
    const fields = visit.pointId === rt.id ? { weighbridgeId: to, pointId: to } : { weighbridgeId: to };
    const row = this.visits.update(
      visit.id,
      fields,
      { actor: SYSTEM_ACTOR, cause: 'scale.offline', data: { from: rt.id, to } },
      'scale_rerouted',
    );
    this.notifications.notify(visit.driverId, visit.id, 'scale_changed', {
      weighbridgeId: to,
      previousId: rt.id,
      reason: 'offline',
    });
    return row;
  }

  /** На платформе что-то стоит или вес машины записан, а она ещё не съехала. */
  private platformOccupied(rt: ScaleRuntime): boolean {
    return rt.awaitingExit !== null || (rt.last?.kg ?? 0) >= PLATFORM_OCCUPIED_KG || beamsBlocked(rt.last);
  }

  /** Ноль проверяем на пустой платформе в покое; пока на ней машина, держим последний результат. */
  private trackZero(rt: ScaleRuntime, reading: ScaleReading): void {
    const { minLoadKg, zeroToleranceKg } = this.ctx.params.weight;
    const empty = rt.awaitingExit === null && reading.kg < minLoadKg && !beamsBlocked(reading);
    if (empty && reading.terminalStable) rt.zeroOk = Math.abs(reading.kg) <= zeroToleranceKg;
  }

  private autoCapture(rt: ScaleRuntime, kg: number): void {
    const head = this.current(rt);
    if (!head) return;
    const step = stepOf(head);
    if (step === null) return;
    try {
      this.record(rt, head, step, kg, false, { kind: 'scale' });
    } catch (err) {
      this.ctx.log.error({ err, scaleId: rt.id, visitId: head.id }, 'auto capture failed');
      // Не повторять каждые 100 мс: оператор увидит машину в очереди и решит вручную.
      rt.awaitingExit = { visitId: head.id, step, captured: false };
    }
  }

  private watchExit(rt: ScaleRuntime, reading: ScaleReading, real: number): void {
    // Луч выезда перекрыт — машина ещё съезжает (колесо на краю), платформа не свободна.
    if (reading.kg >= this.ctx.params.weight.minLoadKg || beamsBlocked(reading)) {
      rt.emptySinceReal = null;
      return;
    }
    rt.emptySinceReal ??= real;
    if (real - rt.emptySinceReal < EXIT_EMPTY_MS) return;
    const done = rt.awaitingExit!;
    rt.awaitingExit = null;
    rt.emptySinceReal = null;
    rt.samples = [];
    try {
      this.onPlatformLeft(done.visitId, rt.id);
    } catch (err) {
      this.ctx.log.error({ err, scaleId: rt.id, visitId: done.visitId }, 'platform exit handling failed');
    }
  }

  /** Машина съехала с платформы: после первого взвешивания — к месту разгрузки, после второго — к выезду. */
  private onPlatformLeft(visitId: string, scaleId: string): void {
    const visit = this.visits.find(visitId);
    if (!visit || visit.weighbridgeId !== scaleId) return;
    const actor: Actor = { kind: 'scale' };
    if (visit.status === 'weigh_in') {
      this.startProcessing(visit, actor);
      return;
    }
    // После второго взвешивания (и на проверке) машина ждёт у выезда.
    const pointId = visit.status === 'weigh_out' || visit.status === 'hold' ? 'exit1' : visit.pointId;
    this.visits.update(visitId, { weighbridgeId: null, pointId }, { actor, cause: 'scale.left' }, null);
  }

  private startProcessing(visit: VisitRow, actor: Actor): VisitRow {
    const material = materialsRepo.getById(this.ctx.db, visit.materialId);
    return this.visits.transition(
      visit.id,
      'processing',
      { processingAt: this.ctx.clock.now(), weighbridgeId: null, pointId: material?.pointId ?? null },
      { actor, cause: 'processing' },
    );
  }

  // ───────────────────────────── Фиксация веса ─────────────────────────────

  private record(rt: ScaleRuntime, visit: VisitRow, step: WeighStep, kg: number, manual: boolean, actor: Actor): VisitRow {
    const { row, seq } = this.ctx.uow.run(() => {
      const now = this.ctx.clock.now();
      const seq = weighingsRepo.nextSeq(this.ctx.db, visit.id);
      weighingsRepo.insert(this.ctx.db, {
        visitId: visit.id,
        scaleId: rt.id,
        at: now,
        kg,
        seq,
        stable: !manual,
        manual,
        operator: actorLabel(actor),
      });
      if (manual) this.raiseManual(visit, rt.id, kg, step);
      const recorders = {
        first: () => this.recordFirst(visit, rt.id, kg, manual, actor, now),
        second: () => this.recordSecond(visit, rt.id, kg, manual, actor, now),
        control: () => this.recordControl(visit, rt.id, kg, manual, actor, now),
      } satisfies Record<WeighStep, () => VisitRow>;
      return { row: recorders[step](), seq };
    });
    rt.awaitingExit = { visitId: visit.id, step, captured: true };
    rt.emptySinceReal = null;
    if (rt.pinnedVisitId === visit.id) rt.pinnedVisitId = null;
    this.queueCache = null;
    this.publish(rt, true);
    this.ctx.bus.emit('weighing.captured', { visitId: visit.id, seq, kg, manual });
    if (step === 'second') this.ctx.bus.emit('weighing.completed', { visitId: visit.id });
    return row;
  }

  private recordFirst(visit: VisitRow, scaleId: string, kg: number, manual: boolean, actor: Actor, now: number): VisitRow {
    const row = this.visits.transition(
      visit.id,
      'weigh_in',
      { weigh1At: now, weigh1Kg: kg, weighbridgeId: scaleId, pointId: scaleId },
      { actor, cause: 'weigh_in', data: { kg, scaleId, manual } },
    );
    this.notifications.notify(visit.driverId, visit.id, 'weighed', {
      step: 'first',
      kg,
      scaleId,
      at: now,
      grossKg: visit.direction === 'inbound' ? kg : null,
      tareKg: visit.direction === 'outbound' ? kg : null,
      netKg: null,
      declaredKg: this.declaredKg(visit),
      diffKg: null,
      diffPct: null,
      verdict: null,
      overloadKg: 0,
      manual,
    });
    return row;
  }

  private recordSecond(visit: VisitRow, scaleId: string, kg: number, manual: boolean, actor: Actor, now: number): VisitRow {
    if (visit.weigh1Kg === null) throw new AppError('internal', 'Second weighing without the first one', { visitId: visit.id });
    const material = materialsRepo.getById(this.ctx.db, visit.materialId);
    if (!material) throw notFound('material', visit.materialId);
    const declaredKg = this.declaredKg(visit);
    const outcome = evaluateWeights(
      this.ctx.db,
      {
        visit,
        firstKg: visit.weigh1Kg,
        secondKg: kg,
        declaredKg,
        material,
        maxGrossKg: vehiclesRepo.get(this.ctx.db, visit.plate)?.maxGrossKg ?? null,
        now,
      },
      this.ctx.params,
    );
    const c = outcome.check;
    let row = this.visits.transition(
      visit.id,
      'weigh_out',
      {
        weigh2At: now,
        weigh2Kg: kg,
        netKg: c.netKg,
        diffKg: c.diffKg,
        diffPct: c.diffPct,
        toleranceKg: c.toleranceKg,
        verdict: c.verdict,
        weighbridgeId: scaleId,
        pointId: scaleId,
      },
      { actor, cause: 'weigh_out', data: { kg, scaleId, manual, netKg: c.netKg, verdict: c.verdict } },
    );
    if (outcome.cusum) supplierStatsRepo.upsert(this.ctx.db, outcome.cusum);
    for (const alert of outcome.alerts) this.alerts.raise(alert);
    if (c.netKg > 0) this.stock.recordWeighing(visit, c.netKg);
    if (visit.waybillId) waybillsRepo.update(this.ctx.db, visit.waybillId, { status: 'delivered' });
    this.notifications.notify(visit.driverId, visit.id, 'weighed', {
      step: 'second',
      kg,
      scaleId,
      at: now,
      grossKg: c.grossKg,
      tareKg: c.tareKg,
      netKg: c.netKg,
      declaredKg,
      diffKg: c.diffKg,
      diffPct: c.diffPct === null ? null : Math.round(c.diffPct * 100) / 100,
      verdict: c.verdict,
      overloadKg: c.overloadKg,
      manual,
    });
    if (c.hold) {
      const reason = c.inconsistent ? 'weight_inconsistent' : 'weight_discrepancy';
      row = this.visits.transition(visit.id, 'hold', { holdReason: reason }, { actor, cause: 'hold', data: { reason } });
      this.notifications.notify(visit.driverId, visit.id, 'hold', { reason });
    }
    return row;
  }

  /** Контроль: совпало — подтверждаем; разошлось больше 2d — пересчитываем по контрольному весу. */
  private recordControl(visit: VisitRow, scaleId: string, kg: number, manual: boolean, actor: Actor, now: number): VisitRow {
    const previousKg = visit.weigh2Kg ?? kg;
    const differs = needsReweigh(previousKg, kg, this.ctx.params.weight);
    let fields = {};
    if (differs && visit.weigh1Kg !== null) {
      const material = materialsRepo.getById(this.ctx.db, visit.materialId);
      if (!material) throw notFound('material', visit.materialId);
      const outcome = evaluateWeights(
        this.ctx.db,
        { visit, firstKg: visit.weigh1Kg, secondKg: kg, declaredKg: this.declaredKg(visit), material, maxGrossKg: null, now },
        this.ctx.params,
      );
      const c = outcome.check;
      // Склад уже учёл нетто по второму взвешиванию — поправляем на разницу.
      if (visit.netKg !== null && c.netKg !== visit.netKg) {
        this.stock.recordWeighing(visit, c.netKg - visit.netKg);
      }
      fields = { weigh2Kg: kg, netKg: c.netKg, diffKg: c.diffKg, diffPct: c.diffPct, verdict: c.verdict };
    }
    const row = this.visits.update(
      visit.id,
      { ...fields, weighbridgeId: scaleId, pointId: scaleId },
      { actor, cause: 'control_weighing', data: { kg, previousKg, differs, scaleId, manual } },
      'control_weighing',
    );
    this.alerts.raise({
      type: 'reweigh_request',
      severity: 'warning',
      visitId: visit.id,
      plate: visit.plate,
      materialId: visit.materialId,
      supplierId: visit.supplierId,
      params: { controlKg: kg, previousKg, differs, netKg: row.netKg, verdict: row.verdict },
    });
    this.notifications.notify(visit.driverId, visit.id, 'weighed', {
      step: 'control',
      kg,
      scaleId,
      at: now,
      grossKg: null,
      tareKg: null,
      netKg: row.netKg,
      declaredKg: this.declaredKg(visit),
      diffKg: row.diffKg,
      diffPct: row.diffPct === null ? null : Math.round(row.diffPct * 100) / 100,
      verdict: row.verdict,
      overloadKg: 0,
      manual,
    });
    return row;
  }

  private raiseManual(visit: VisitRow, scaleId: string, kg: number, step: WeighStep): void {
    this.alerts.raise({
      type: 'manual_weight',
      severity: 'warning',
      visitId: visit.id,
      plate: visit.plate,
      dedupeKey: alertKey('manual_weight', `${visit.id}:${step}`),
      params: { scaleId, kg, step },
    });
  }

  private declaredKg(visit: VisitRow): number | null {
    return visit.waybillId ? (waybillsRepo.getById(this.ctx.db, visit.waybillId)?.declaredNetKg ?? null) : null;
  }

  // ───────────────────────────── Очередь и состояние ─────────────────────────────

  /** Кто сейчас на платформе: только что взвешенный (ещё не съехал), назначенный оператором или первый в очереди. */
  private current(rt: ScaleRuntime): VisitRow | null {
    if (rt.awaitingExit) return this.visits.find(rt.awaitingExit.visitId);
    const queue = this.queue(rt.id);
    return queue.find((v) => v.id === rt.pinnedVisitId) ?? queue[0] ?? null;
  }

  private queue(scaleId: string): VisitRow[] {
    return this.queues().get(scaleId) ?? [];
  }

  private queues(): Map<string, VisitRow[]> {
    if (this.queueCache) return this.queueCache;
    const byScale = new Map<string, VisitRow[]>();
    for (const v of visitsRepo.listActive(this.ctx.db)) {
      if (v.weighbridgeId === null || !isOnSiteStatus(v.status) || stepOf(v) === null) continue;
      const list = byScale.get(v.weighbridgeId) ?? [];
      list.push(v);
      byScale.set(v.weighbridgeId, list);
    }
    // Кто раньше встал в очередь к весам (въехал или закончил разгрузку), тот раньше взвешивается.
    for (const list of byScale.values()) list.sort((a, b) => a.updatedAt - b.updatedAt || a.seq - b.seq);
    this.queueCache = byScale;
    return byScale;
  }

  private stateOf(rt: ScaleRuntime): ScaleStateDTO {
    const visit = this.current(rt);
    const step = visit ? (rt.awaitingExit?.step ?? stepOf(visit)) : null;
    return {
      id: rt.id,
      name: this.nameOf(rt.id),
      kg: rt.last?.kg ?? 0,
      stable: rt.stability?.stable ?? false,
      online: rt.terminal.isOnline(),
      visitId: visit?.id ?? null,
      plate: visit?.plate ?? null,
      step: step === null ? 'idle' : step === 'first' ? 'first' : 'second',
      updatedAt: rt.last?.at ?? this.ctx.clock.now(),
      sensors: this.sensorsOf(rt),
      captureBlock: this.captureBlockOf(rt),
    };
  }

  /**
   * Почему вес машины на платформе сейчас не записывается по терминалу. Связь — всегда (весовщику
   * важно знать и при пустой платформе); остальное — только когда есть что записывать.
   */
  private captureBlockOf(rt: ScaleRuntime): CaptureBlockReason | null {
    if (!rt.terminal.isOnline()) return 'offline';
    if (rt.awaitingExit?.captured) return null;
    if (beamsBlocked(rt.last)) return 'beam_blocked';
    if ((rt.last?.kg ?? 0) < this.ctx.params.weight.minLoadKg) return null;
    return rt.stability?.stable ? null : 'not_stable';
  }

  /** Датчики платформы для экрана; null — терминал их не отдаёт. */
  private sensorsOf(rt: ScaleRuntime): ScaleSensorsDTO | null {
    const last = rt.last;
    const platform = last?.platform ?? null;
    if (last === null || platform === null) return null;
    const online = rt.terminal.isOnline();
    const occupied =
      rt.awaitingExit !== null ||
      last.kg >= this.ctx.params.weight.minLoadKg ||
      platform.entryBeamBlocked ||
      platform.exitBeamBlocked;
    return {
      cellsKg: platform.cellsKg,
      entryBeamBlocked: platform.entryBeamBlocked,
      exitBeamBlocked: platform.exitBeamBlocked,
      lightEntry: online && rt.zeroOk && !occupied ? 'green' : 'red',
      lightExit: rt.awaitingExit?.captured ? 'green' : 'red',
      terminalStable: last.terminalStable,
      zeroOk: rt.zeroOk,
      link: online ? 'ok' : 'lost',
    };
  }

  /**
   * Живое состояние весов на экраны. force — сразу и без сравнения (смена лучей, связи, записанный
   * вес); иначе не чаще PUBLISH_INTERVAL_MS и только если что-то видимое изменилось, плюс
   * контрольная отправка раз в PUBLISH_HEARTBEAT_MS.
   */
  private publish(rt: ScaleRuntime, force: boolean): void {
    const real = this.ctx.realNow();
    const sinceLast = real - rt.lastPublishedReal;
    if (!force && sinceLast < PUBLISH_INTERVAL_MS) return;
    const state = this.stateOf(rt);
    const key = publishedKey(state);
    if (!force && key === rt.lastPublishedKey && sinceLast < PUBLISH_HEARTBEAT_MS) return;
    rt.lastPublishedReal = real;
    rt.lastPublishedKey = key;
    this.ctx.bus.publish('scale', state);
  }

  private runtime(scaleId: string): ScaleRuntime {
    const rt = this.runtimes.get(scaleId);
    if (!rt) throw notFound('scale', scaleId);
    return rt;
  }

  private nameOf(id: string): ScaleStateDTO['name'] {
    if (this.names === null) {
      this.names = new Map(pointsRepo.listByKind(this.ctx.db, 'weighbridge').map((p) => [p.id, pointName(p)]));
    }
    return this.names.get(id) ?? { ru: id, kk: id, en: id };
  }

  private reset(): void {
    this.queueCache = null;
    for (const rt of this.runtimes.values()) {
      rt.awaitingExit = null;
      rt.pinnedVisitId = null;
      rt.emptySinceReal = null;
      rt.heldByBeam = false;
      rt.beamSince = null;
      rt.beamAlertKey = null;
      rt.beamAlertRetryAt = 0;
      rt.lastPublishedKey = null;
    }
  }
}

/** Перекрыт ли луч въезда или выезда (терминал без датчиков — никогда). */
function beamsBlocked(reading: ScaleReading | null): boolean {
  const p = reading?.platform;
  return p ? p.entryBeamBlocked || p.exitBeamBlocked : false;
}

/** Какой луч перекрыт (въезда — в первую очередь); null — оба свободны или датчиков нет. */
function blockedBeam(reading: ScaleReading): PlatformBeam | null {
  const p = reading.platform;
  if (p?.entryBeamBlocked) return 'entry';
  if (p?.exitBeamBlocked) return 'exit';
  return null;
}

function beamsKey(reading: ScaleReading | null): string {
  const p = reading?.platform;
  return p ? `${p.entryBeamBlocked ? 1 : 0}${p.exitBeamBlocked ? 1 : 0}` : '-';
}

/** Ключ тревог «колесо на краю» одной весовой (дальше — id визита). */
function beamAlertPrefix(scaleId: string): string {
  return alertKey('platform_beam', `${scaleId}:`);
}

/**
 * Что видно на экранах весов: вес, устойчивость, связь, машина и шаг, причина «не записывается»,
 * лучи, светофоры, ноль. Время показания и нагрузки по ячейкам сюда не входят — они меняются
 * на каждом показании, а смысла не меняют.
 */
function publishedKey(s: ScaleStateDTO): string {
  const p = s.sensors;
  const sensors = p
    ? [p.entryBeamBlocked, p.exitBeamBlocked, p.lightEntry, p.lightExit, p.zeroOk, p.link, p.terminalStable].join(',')
    : '-';
  return [s.kg, s.stable, s.online, s.visitId ?? '', s.plate ?? '', s.step, s.captureBlock ?? '', sensors].join('|');
}

/** Какое взвешивание ждёт визит; null — никакое. */
export function stepOf(v: Pick<VisitRow, 'status' | 'weighbridgeId' | 'reweighRequestedAt'>): WeighStep | null {
  if (v.status === 'at_gate') return 'first';
  if (v.status === 'processing' && v.weighbridgeId !== null) return 'second';
  if (v.status === 'hold' && v.reweighRequestedAt !== null && v.weighbridgeId !== null) return 'control';
  return null;
}
