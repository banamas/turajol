/**
 * Сценарии демо-пульта (DEMO_SCENARIOS): разыгрываются на настоящих машинах дня через те же
 * сервисы и железо, что и всё остальное, — ИИ, весовая и КПП реагируют сами. Каждый сценарий
 * возвращает машину, на которой он разыгран (для подсветки на экране). Номер запуска меняет
 * выбор машины: повторный запуск — другая машина.
 *
 * Неисправности оборудования (колесо на краю весов, обрыв связи с весами, препятствие под стрелой)
 * длятся заданное реальное время и проходят сами (sim/faults.ts) — демо продолжается.
 */
import type { DemoScenario } from '@tz/shared';
import { MINUTE, isFinalStatus } from '@tz/shared';
import type { VisitRow } from '../db/types';
import type { DemoScenarioResult } from '../services';
import { BIASED_SUPPLIER_ID } from './cargo';
import { attempt } from './context';
import type { SimEngine } from './engine';
import { estimateArrivalFrom, remainingM } from './motion';
import { rngFor, type Rng } from './random';
import type { TruckAgent } from './truck-agent';

/** Сколько ждать живого охранника на КПП в сценариях про камеру, прежде чем «охрана» пропустит сама. */
const HUMAN_GUARD_PATIENCE_MS = 6 * MINUTE;
const INFLATED_BIAS = 0.04;
/**
 * Приписка «чуть-чуть»: +0,7 % к факту — каждый рейс проходит проверку (допуск известняка 1 %),
 * а CUSUM поставщика (по истории сида он уже накоплен, S ≈ 2–3) поднимает тревогу через 3–5 поставок.
 */
const SUPPLIER_BIAS = 0.007;
const SUPPLIER_BIAS_TRUCKS = 6;
/**
 * «Молча опаздывает»: ползёт в пробке на ремонте дороги и не предупреждает. Берём машину в 8–40 км:
 * ближе прогноз ИИ опирается на измеренную скорость, а не на профиль маршрута, и видит опоздание быстро.
 */
const LATE_SILENT_SLOWDOWN = 0.2;
const LATE_SILENT_KM: readonly [number, number] = [8, 40];
/** Опоздание должно быть заметным: ИИ уверенно видит его, если машина не успевает минимум на 15 мин. */
const LATE_MARGIN_MS = 15 * MINUTE;
/** «Приписка веса»: машина, которая будет у весов в ближайшие 40 мин модели. */
const INFLATED_SOON_MS = 40 * MINUTE;
const STOCK_CRISIS_MATERIAL = 'limestone';
const STOCK_CRISIS_LEVEL = 1.1;
const RUSH_SIZE: readonly [number, number] = [8, 10];
/** Обрыв связи — у весов №1: их очередь уходит на №2. */
const LINK_LOST_SCALE = 'wb1';

const NONE: DemoScenarioResult = { ok: false, visitId: null, plate: null };

/** Где машина в «конвейере» до первого взвешивания: чем ближе к весам, тем раньше сработает сценарий. */
const PIPELINE_RANK: Readonly<Record<string, number>> = {
  at_gate: 0,
  called: 1,
  arrived: 2,
  en_route: 3,
  booked: 4,
};

export function runScenario(engine: SimEngine, scenario: DemoScenario, now: number): DemoScenarioResult {
  const rng = rngFor(engine.plan.dateKey, 'scenario', scenario, engine.nextScenarioRun());
  switch (scenario) {
    case 'breakdown':
      return breakdown(engine, rng, now);
    case 'late_silent':
      return lateSilent(engine, rng, now);
    case 'inflated_weight':
      return inflatedWeight(engine, now);
    case 'supplier_bias':
      return supplierBias(engine, rng);
    case 'unknown_plate':
      return unknownPlate(engine, rng);
    case 'low_confidence':
      return lowConfidence(engine, rng, now);
    case 'stock_crisis':
      return stockCrisis(engine);
    case 'morning_rush':
      return morningRush(engine, rng);
    case 'axle_off_platform':
      return axleOffPlatform(engine);
    case 'scale_link_lost':
      return scaleLinkLost(engine);
    case 'gate_obstacle':
      return gateObstacle(engine);
  }
}

/** Поломка в пути: машина ближайшего окна встаёт на трассе, водитель жмёт «Поломка». */
function breakdown(engine: SimEngine, rng: Rng, now: number): DemoScenarioResult {
  const candidates = drivingWithGps(engine).filter(({ visit }) => visit.breakdownAt === null);
  const top = candidates
    .sort((a, b) => (a.visit.slotStart ?? Infinity) - (b.visit.slotStart ?? Infinity))
    .slice(0, 3);
  const pick = top.length > 0 ? rng.pick(top) : null;
  if (!pick || !pick.agent.breakDownNow(now, engine.ctx)) return NONE;
  return resultOf(pick.visit);
}

/**
 * Молча опаздывает: машина в пути, которая сейчас успевает впритык, сильно замедляется и ничего
 * не сообщает. ИИ замечает опоздание по GPS (две оценки подряд) и переносит её окно.
 */
function lateSilent(engine: SimEngine, rng: Rng, now: number): DemoScenarioResult {
  const graceMs = engine.ctx.services.settings.get().graceMin * MINUTE;
  const scored = drivingWithGps(engine)
    .filter(({ visit, agent }) => {
      const km = remainingKm(agent);
      return (
        visit.breakdownAt === null &&
        visit.slotEnd !== null &&
        km >= LATE_SILENT_KM[0] &&
        km <= LATE_SILENT_KM[1]
      );
    })
    .map((c) => ({ ...c, marginMs: lateMarginMs(engine, c.agent, c.visit, now, graceMs) }))
    .sort((a, b) => b.marginMs - a.marginMs);
  const convincing = scored.filter((c) => c.marginMs >= LATE_MARGIN_MS);
  const pick = convincing.length > 0 ? rng.pick(convincing.slice(0, 3)) : (scored[0] ?? null);
  if (!pick) return NONE;
  pick.agent.slowDown(LATE_SILENT_SLOWDOWN);
  return resultOf(pick.visit);
}

/** На сколько машина опоздает за конец окна + льготу, если поползёт (по «истине» мира симуляции). */
function lateMarginMs(
  engine: SimEngine,
  agent: TruckAgent,
  visit: VisitRow,
  now: number,
  graceMs: number,
): number {
  const run = agent.run;
  if (!run?.drive || visit.slotEnd === null) return Number.NEGATIVE_INFINITY;
  const arrival = estimateArrivalFrom(
    run.route,
    run.profile,
    engine.ctx.env,
    { ...run.drive, at: now },
    LATE_SILENT_SLOWDOWN,
  );
  return arrival - (visit.slotEnd + graceMs);
}

/**
 * Приписка в накладной: ближайшая к весам машина с сырьём везёт меньше, чем написано, — на 4 %,
 * а у влажной глины (допуск 2 %) на 5 %, чтобы расхождение было заведомо критичным (> 2 допусков).
 * «Северный» исключаем: разовая крупная приписка у него сама подняла бы CUSUM и смешала два сюжета
 * демо (разовая крупная приписка и систематическая мелкая).
 */
function inflatedWeight(engine: SimEngine, now: number): DemoScenarioResult {
  const tolerances = new Map(
    engine.world.allSuppliers().map((s) => [s.id, engine.world.material(s.materialId).tolerancePct]),
  );
  const inbound = notWeighedInbound(engine).sort((a, b) => byPipeline(a.visit, b.visit));
  // Тревога должна прийти в пределах демо: берём машину, которая уже у завода или подъедет скоро.
  const soon = inbound.filter(({ visit }) => (visit.etaAt ?? visit.slotStart ?? Infinity) <= now + INFLATED_SOON_MS);
  const pick =
    soon.find(({ visit }) => visit.supplierId !== BIASED_SUPPLIER_ID) ??
    // Других поблизости нет — лучше показать приписку на «Северном», чем не показать вовсе.
    soon[0] ??
    inbound[0];
  if (!pick) return NONE;
  const tolerancePct = tolerances.get(pick.visit.supplierId ?? '') ?? 2;
  pick.agent.inflateWaybill(criticalBias(tolerancePct));
  return resultOf(pick.visit);
}

/** Приписка, заведомо больше двух допусков материала: не меньше 4 % и не меньше 2,5 допуска. */
function criticalBias(tolerancePct: number): number {
  return Math.max(INFLATED_BIAS, (2.5 * tolerancePct) / 100);
}

/**
 * Систематическая приписка «Северного»: шесть ближайших поставок идут с +0,7 % — каждая в допуске,
 * но CUSUM поднимает тревогу через 3–5 из них. Мало машин в пути — добавляем из резерва (они сразу у КПП).
 */
function supplierBias(engine: SimEngine, rng: Rng): DemoScenarioResult {
  const open = engine.ctx.services.alerts
    .list('open')
    .find((a) => a.type === 'supplier_bias' && a.supplierId === BIASED_SUPPLIER_ID);
  if (open) return { ok: true, visitId: open.visitId, plate: open.plate };
  const pipeline = notWeighedInbound(engine)
    .filter(({ visit }) => visit.supplierId === BIASED_SUPPLIER_ID)
    .sort((a, b) => byPipeline(a.visit, b.visit))
    .slice(0, SUPPLIER_BIAS_TRUCKS);
  for (const { agent } of pipeline) agent.inflateWaybill(SUPPLIER_BIAS);
  const missing = SUPPLIER_BIAS_TRUCKS - pipeline.length;
  const spares = rng.shuffle(
    engine.yard.available(engine.ctx, engine.floor).filter((t) => t.supplierId === BIASED_SUPPLIER_ID),
  );
  for (const truck of spares.slice(0, Math.max(0, missing))) {
    engine.yard.dispatch(truck, engine.ctx, engine.floor, {
      guardPatienceMs: null,
      quality: 'good',
      inflateBias: SUPPLIER_BIAS,
    });
  }
  const first = pipeline[0];
  if (first) return resultOf(first.visit);
  const spare = spares[0];
  return spare ? { ok: true, visitId: null, plate: spare.plate } : NONE;
}

/** Машина без записи у КПП: камера читает номер, которого нет среди ожидаемых, — тревога охране. */
function unknownPlate(engine: SimEngine, rng: Rng): DemoScenarioResult {
  const spares = engine.yard.available(engine.ctx, engine.floor);
  if (spares.length === 0) return NONE;
  const truck = rng.pick(spares);
  engine.yard.dispatch(truck, engine.ctx, engine.floor, {
    guardPatienceMs: HUMAN_GUARD_PATIENCE_MS,
    quality: 'good',
  });
  return { ok: true, visitId: null, plate: truck.plate };
}

/**
 * Грязный номер: камера читает номер машины с ошибкой и низкой уверенностью — решение «подтвердите»,
 * охрана пропускает одним касанием. Берём машину со стоянки (она сразу едет к камере), иначе —
 * ближайшую к заводу: грязный номер прочитается, когда её вызовут.
 */
function lowConfidence(engine: SimEngine, rng: Rng, now: number): DemoScenarioResult {
  const withVisits = engine.trucks
    .map((agent) => ({ agent, visit: visitOf(engine, agent) }))
    .filter((c): c is Candidate => c.visit !== null);
  const { earlyToleranceMin, graceMin } = engine.ctx.services.settings.get();
  const readiness = (visit: VisitRow) => gateReadiness(visit, now, earlyToleranceMin, graceMin);
  const atPlant = withVisits
    .filter(({ visit }) => ['parked', 'to_gate', 'gate_queue'].includes(engine.floor.phaseOf(visit.id) ?? ''))
    .sort((a, b) => readiness(b.visit) - readiness(a.visit));
  const onTheWay = withVisits
    .filter(({ agent, visit }) => agent.isDriving() && engine.floor.phaseOf(visit.id) === null)
    .sort((a, b) => remainingKm(a.agent) - remainingKm(b.agent));
  // Только машина, которую КПП сейчас и ждёт (вызвана или в своём окне): у ранней камера скажет
  // «рано», а не «плохо видно номер». Таких нет — ближайшая в пути: номер прочитается, когда её вызовут.
  const best = atPlant.length > 0 ? readiness(atPlant[0]!.visit) : 0;
  const ready = best > 0 ? atPlant.filter(({ visit }) => readiness(visit) === best) : [];
  const pick = ready.length > 0 ? rng.pick(ready.slice(0, 3)) : (onTheWay[0] ?? null);
  if (!pick) return NONE;
  const read = {
    raw: dirtyPlate(pick.visit.plate),
    confidence: Math.round(rng.uniform(0.72, 0.8) * 100) / 100,
  };
  engine.floor.prepareDirtyRead(pick.visit.id, read, HUMAN_GUARD_PATIENCE_MS);
  return resultOf(pick.visit);
}

/** Известняк заканчивается: запас падает до минимума + 10 %, ИИ поднимает приоритет известняку. */
function stockCrisis(engine: SimEngine): DemoScenarioResult {
  const { services } = engine.ctx;
  const material = services.bootstrap.bootstrap().materials.find((m) => m.id === STOCK_CRISIS_MATERIAL);
  if (!material) return NONE;
  const delta = material.minStockT * STOCK_CRISIS_LEVEL - material.stockT;
  if (attempt(engine.ctx, 'stock crisis', () => services.stock.adjust(STOCK_CRISIS_MATERIAL, delta)) === null)
    return NONE;
  attempt(engine.ctx, 'replan after stock crisis', () => services.planner.runOnce());
  const next = engine.trucks
    .map((agent) => visitOf(engine, agent))
    .filter((v): v is VisitRow => v !== null && v.materialId === STOCK_CRISIS_MATERIAL && v.weigh1At === null)
    .sort(byPipeline)[0];
  return { ok: true, visitId: next?.id ?? null, plate: next?.plate ?? null };
}

/** Утренний наплыв: 8–10 машин без записи у КПП одновременно. */
function morningRush(engine: SimEngine, rng: Rng): DemoScenarioResult {
  const count = rng.int(RUSH_SIZE[0], RUSH_SIZE[1]);
  const trucks = rng.shuffle(engine.yard.available(engine.ctx, engine.floor)).slice(0, count);
  for (const truck of trucks) {
    engine.yard.dispatch(truck, engine.ctx, engine.floor, { guardPatienceMs: null, quality: 'good' });
  }
  const first = trucks[0];
  return first ? { ok: true, visitId: null, plate: first.plate } : NONE;
}

/**
 * Колесо на краю весов: машина, что стоит на весах (или заедет первой), встаёт не целиком — луч
 * перекрыт, вес занижен, весовая его не записывает. Через ~20 с — тревога весовщику и подсказка
 * водителю; через 45 с реального времени водитель проезжает вперёд, и вес записывается как обычно.
 */
function axleOffPlatform(engine: SimEngine): DemoScenarioResult {
  const target = engine.floor.nextOnPlatform(engine.ctx);
  engine.ctx.faults.armAxleOff(
    { visitId: target?.visitId ?? null, scaleId: target?.scaleId ?? null },
    engine.ctx.hardware,
  );
  return target ? { ok: true, visitId: target.visitId, plate: target.plate } : { ok: true, visitId: null, plate: null };
}

/**
 * Весы №1 теряют связь с терминалом на 45 с реального времени: вес на них не записать, очередь
 * уходит на №2 (водителям — куда ехать), диспетчеру — тревога. Связь возвращается сама.
 */
function scaleLinkLost(engine: SimEngine): DemoScenarioResult {
  const { hardware, services } = engine.ctx;
  if (!engine.ctx.faults.loseLink(LINK_LOST_SCALE, hardware)) return NONE;
  // Машина на платформе остаётся на этих весах — её и показываем.
  const state = services.weighing.state(LINK_LOST_SCALE);
  return { ok: true, visitId: state.visitId, plate: state.plate };
}

/**
 * Что-то под стрелой КПП: появляется, когда стрелу поднимут для очередной машины (под закрытой —
 * никогда), и ИК-луч перекрыт ~30 с — стрела не опускается.
 */
function gateObstacle(engine: SimEngine): DemoScenarioResult {
  engine.ctx.faults.armObstacle();
  return { ok: true, visitId: null, plate: null };
}

// ───────────────────────────── Выбор машин ─────────────────────────────

interface Candidate {
  readonly agent: TruckAgent;
  readonly visit: VisitRow;
}

function visitOf(engine: SimEngine, agent: TruckAgent): VisitRow | null {
  const visitId = agent.visitId;
  const visit = visitId === null ? null : engine.ctx.services.visits.find(visitId);
  return visit && !isFinalStatus(visit.status) ? visit : null;
}

/** Машины в пути со смартфоном: ИИ видит их по GPS. */
function drivingWithGps(engine: SimEngine): Candidate[] {
  return engine.trucks
    .filter((agent) => agent.isDriving() && agent.truck.device === 'app')
    .map((agent) => ({ agent, visit: visitOf(engine, agent) }))
    .filter((c): c is Candidate => c.visit?.status === 'en_route' && remainingKm(c.agent) >= 3);
}

/** Привоз, ещё не стоявший на весах (накладную менять поздно, если брутто уже взвешено). */
function notWeighedInbound(engine: SimEngine): Candidate[] {
  return engine.trucks
    .filter((agent) => agent.truck.direction === 'inbound')
    .map((agent) => ({ agent, visit: visitOf(engine, agent) }))
    .filter(
      (c): c is Candidate => c.visit !== null && c.visit.weigh1At === null && c.visit.status in PIPELINE_RANK,
    )
    .filter(({ visit }) => {
      const phase = engine.floor.phaseOf(visit.id);
      return phase !== 'on_platform' && phase !== 'ticket';
    });
}

function byPipeline(a: VisitRow, b: VisitRow): number {
  return (
    (PIPELINE_RANK[a.status] ?? 9) - (PIPELINE_RANK[b.status] ?? 9) ||
    (a.etaAt ?? a.slotStart ?? Infinity) - (b.etaAt ?? b.slotStart ?? Infinity) ||
    a.id.localeCompare(b.id)
  );
}

function remainingKm(agent: TruckAgent): number {
  const run = agent.run;
  return run?.drive ? remainingM(run.route, run.drive) / 1000 : 0;
}

/**
 * Насколько машина «своя» для КПП прямо сейчас: вызвана — 2, в своём окне по правилам КПП
 * (начало − ранний допуск … конец + льгота, не в режиме ожидания) — 1, иначе 0.
 * Тогда камера скажет «подтвердите» из-за грязного номера, а не из-за раннего приезда.
 */
function gateReadiness(visit: VisitRow, now: number, earlyToleranceMin: number, graceMin: number): number {
  if (visit.status === 'called') return 2;
  const inWindow =
    !visit.standby &&
    visit.slotStart !== null &&
    visit.slotEnd !== null &&
    now >= visit.slotStart - earlyToleranceMin * MINUTE &&
    now <= visit.slotEnd + graceMin * MINUTE;
  return inWindow ? 1 : 0;
}

/** Грязь на номере: одна цифра читается похожей буквой (коррекция по формату её исправит). */
function dirtyPlate(plate: string): string {
  const twins: Readonly<Record<string, string>> = {
    '0': 'O',
    '8': 'B',
    '5': 'S',
    '2': 'Z',
    '1': 'I',
    '6': 'G',
  };
  const idx = [...plate].findIndex((ch) => ch in twins);
  if (idx < 0) return plate;
  return plate.slice(0, idx) + twins[plate[idx]!]! + plate.slice(idx + 1);
}

function resultOf(visit: VisitRow): DemoScenarioResult {
  return { ok: true, visitId: visit.id, plate: visit.plate };
}
