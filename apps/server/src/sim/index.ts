/**
 * Демо-симулятор «Тура Жол»: генерация дня (~100 рейсов по записи и машины без записи; в каждом окне
 * два места всегда свободны для живой записи жюри), движение по маршрутам, водители-персоны,
 * физика КПП и весовой для всех визитов, сценарии демо-пульта. Пользуется только публичными
 * методами сервисов и адаптеров — ведёт себя как настоящие водители, камеры и весы.
 */
export { createSimulator, type Simulator, type SimulatorDeps } from './simulator';
export {
  HeadlessDay,
  uniformSchedule,
  warmUpSchedule,
  type HeadlessDayOptions,
  type HeadlessSchedule,
} from './headless';
export { SimEngine, type EngineState, type SimPorts } from './engine';
export {
  planDay,
  planForDay,
  plannedTripCount,
  firstEventAt,
  type DayPlan,
  type PlannedTrip,
} from './day-plan';
export { runScenario } from './scenarios';
export { SimWorld, type SimTruck, type SimRoute } from './world';
export type { SimHardware, PlatformScale } from './hardware';
