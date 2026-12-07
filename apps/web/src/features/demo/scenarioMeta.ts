/**
 * Сценарии демо-пульта: значок, группа и экран, где жюри видит результат.
 *  - «Рейсы и вес» — ситуации с машинами и накладными (ИИ, весовая, отчёт);
 *  - «Сбои оборудования» — неисправности, которые система ловит по датчикам: колесо на краю весов,
 *    обрыв связи с весовым терминалом, препятствие под стрелой КПП. Идут 30–45 с реального времени
 *    при любой скорости демо и проходят сами.
 */
import { DEMO_SCENARIOS, type DemoScenario } from '@tz/shared';
import {
  CloudFog,
  Construction,
  Factory,
  Scale,
  ScanLine,
  Sunrise,
  Timer,
  TrendingUp,
  Unplug,
  Weight,
  Wrench,
  type LucideIcon,
} from 'lucide-react';

export const SCENARIO_ICONS: Readonly<Record<DemoScenario, LucideIcon>> = {
  breakdown: Wrench,
  late_silent: Timer,
  inflated_weight: Scale,
  supplier_bias: TrendingUp,
  unknown_plate: ScanLine,
  low_confidence: CloudFog,
  stock_crisis: Factory,
  morning_rush: Sunrise,
  axle_off_platform: Weight,
  scale_link_lost: Unplug,
  gate_obstacle: Construction,
};

export type ScenarioGroup = 'trips' | 'faults';

const FAULTS: ReadonlySet<DemoScenario> = new Set(['axle_off_platform', 'scale_link_lost', 'gate_obstacle']);

export function scenarioGroup(scenario: DemoScenario): ScenarioGroup {
  return FAULTS.has(scenario) ? 'faults' : 'trips';
}

/** Сценарии по группам в порядке контракта — новый сценарий сам попадёт в «Рейсы и вес». */
export const SCENARIO_GROUPS: ReadonlyArray<{ group: ScenarioGroup; scenarios: readonly DemoScenario[] }> = (
  ['trips', 'faults'] as const
).map((group) => ({
  group,
  scenarios: DEMO_SCENARIOS.filter((scenario) => scenarioGroup(scenario) === group),
}));

/** Экран, где виден результат сценария. */
type Screen = 'dispatcher' | 'gate' | 'scale' | 'report';

const SCENARIO_SCREEN: Readonly<Record<DemoScenario, Screen>> = {
  breakdown: 'dispatcher',
  late_silent: 'dispatcher',
  inflated_weight: 'scale',
  supplier_bias: 'report',
  unknown_plate: 'gate',
  low_confidence: 'gate',
  stock_crisis: 'dispatcher',
  morning_rush: 'dispatcher',
  axle_off_platform: 'scale',
  scale_link_lost: 'scale',
  gate_obstacle: 'gate',
};

export interface ScreenContext {
  /** Весы завода по порядку: «весы №1» — первые (сценарий обрыва связи берёт их). */
  scaleIds: readonly string[];
  /** Весы, на которых стоит машина сценария, если известны (колесо на краю). */
  scaleId?: string | null;
}

/** Адрес экрана сценария; для весовой — сразу с нужными весами. */
export function scenarioPath(scenario: DemoScenario, context: ScreenContext): string {
  const screen = SCENARIO_SCREEN[scenario];
  if (screen !== 'scale') return `/${screen}`;
  const scaleId = scenario === 'scale_link_lost' ? (context.scaleIds[0] ?? null) : (context.scaleId ?? null);
  return scaleId ? `/scale?scale=${encodeURIComponent(scaleId)}` : '/scale';
}

/**
 * Где срабатывает сбой, который сервер «взводит» на следующую машину: колесо на краю — на весах,
 * препятствие под стрелой — на КПП (появится, когда стрелу поднимут для очередной машины).
 */
export type ArmedPlace = 'scale' | 'gate';

const ARMED_PLACE: Partial<Readonly<Record<DemoScenario, ArmedPlace>>> = {
  axle_off_platform: 'scale',
  gate_obstacle: 'gate',
};

/**
 * Сценарий взведён, но ещё не сработал: сервер не назвал машину (plate = null) — сбой случится на
 * следующей. Тогда тост говорит «сработает…», а не «Запущено» с пустым местом вместо номера.
 * Остальные сценарии без номера (дефицит сырья, весы без связи) действуют сразу — для них null.
 */
export function armedPlace(
  scenario: DemoScenario,
  result: { ok: boolean; plate: string | null },
): ArmedPlace | null {
  if (!result.ok || result.plate !== null) return null;
  return ARMED_PLACE[scenario] ?? null;
}
