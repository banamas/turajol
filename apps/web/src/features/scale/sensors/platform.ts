/**
 * Платформа весов 18 × 3,4 м (docs/ARCHITECTURE.md §6) и её датчики простыми словами.
 *
 * Порядок тензодатчиков в ScaleSensorsDTO.cellsKg — парами от въезда к выезду:
 * [въезд-левый, въезд-правый, середина-левый, середина-правый, выезд-левый, выезд-правый].
 * «Левый» — по ходу движения (на схеме сверху), машина едет слева направо.
 */
import type { ScaleSensorsDTO, ScaleStateDTO } from '@tz/shared';
import type { Tone } from '@/ui';
import { MIN_LOAD_KG } from '../scalePhase';

export const PLATFORM_LENGTH_M = 18;
export const PLATFORM_WIDTH_M = 3.4;
/** Опоры крайних датчиков — в 0,6 м от торцов (как у симулятора весов на сервере, axle-loads.ts). */
const CELL_INSET_M = 0.6;
/** Платформа из двух модулей по 9 м: стык посередине, на нём средняя пара датчиков. */
export const MODULE_JOINTS_M: readonly number[] = [9];

export interface LoadCell {
  index: number;
  /** Расстояние от въездного торца, м. */
  xM: number;
  side: 'left' | 'right';
  kg: number;
}

/** Датчики на схеме: пары равномерно вдоль платформы. */
export function loadCells(cellsKg: readonly number[]): LoadCell[] {
  const pairs = Math.ceil(cellsKg.length / 2);
  const span = PLATFORM_LENGTH_M - CELL_INSET_M * 2;
  return cellsKg.map((kg, index) => {
    const pair = Math.floor(index / 2);
    const xM = pairs > 1 ? CELL_INSET_M + (pair * span) / (pairs - 1) : PLATFORM_LENGTH_M / 2;
    return { index, xM, side: index % 2 === 0 ? 'left' : 'right', kg };
  });
}

/** Где вдоль платформы центр нагрузки, м от въезда; null — платформа пустая. */
export function loadCenterM(cells: readonly LoadCell[]): number | null {
  const total = cells.reduce((sum, cell) => sum + Math.max(0, cell.kg), 0);
  if (total < MIN_LOAD_KG) return null;
  return cells.reduce((sum, cell) => sum + Math.max(0, cell.kg) * cell.xM, 0) / total;
}

/** Что сейчас происходит на платформе — одной фразой для весовщика. */
export type PlatformMeaning =
  | 'noLink'
  | 'edgeEntry'
  | 'edgeExit'
  | 'drivingOn'
  | 'drivingOff'
  | 'settling'
  | 'checking'
  | 'steady'
  | 'empty'
  | 'zeroOff';

export const MEANING_TONE: Readonly<Record<PlatformMeaning, Tone>> = {
  noLink: 'danger',
  edgeEntry: 'danger',
  edgeExit: 'danger',
  drivingOn: 'info',
  drivingOff: 'info',
  settling: 'info',
  checking: 'info',
  steady: 'success',
  empty: 'neutral',
  zeroOff: 'warning',
};

/**
 * Перекрытый ИК-луч при машине на весах — колесо на краю платформы: часть веса уходит на землю
 * (известная схема обмана «ось мимо весов»), поэтому вес не фиксируем, пока луч не освободится.
 * Но секунду-другую луч перекрыт у каждой машины — пока она заезжает (луч въезда) или съезжает
 * (луч выезда). «Колесо на краю» — только когда это подтверждено (edgeHeld, см. usePlatformEdge).
 * systemChecking — система ещё набирает своё окно устойчивости (systemCheckingWeight): «стоит ровно,
 * можно фиксировать» говорим, только когда и терминал, и система согласны.
 */
export function platformMeaning(
  sensors: ScaleSensorsDTO,
  totalKg: number,
  online: boolean,
  edgeHeld: boolean,
  systemChecking = false,
): PlatformMeaning {
  if (!online || sensors.link === 'lost') return 'noLink';
  const loaded = totalKg >= MIN_LOAD_KG;
  if (sensors.entryBeamBlocked) return loaded && edgeHeld ? 'edgeEntry' : 'drivingOn';
  if (sensors.exitBeamBlocked) return loaded && edgeHeld ? 'edgeExit' : 'drivingOff';
  if (!loaded) return sensors.zeroOk ? 'empty' : 'zeroOff';
  if (!sensors.terminalStable) return 'settling';
  // Терминал уже говорит «стабильно», а система ещё досчитывает своё окно устойчивости.
  return systemChecking ? 'checking' : 'steady';
}

/**
 * Система ещё проверяет вес (captureBlock 'not_stable': машина на платформе целиком, вес не записан,
 * окно устойчивости на сервере не набрано). Флаг терминала «стабильно» в это время — ещё не вердикт.
 */
export function systemCheckingWeight(captureBlock: ScaleStateDTO['captureBlock']): boolean {
  return captureBlock === 'not_stable';
}

/** Длина «следа» машины на схеме, м: типичный самосвал / тягач с полуприцепом не короче. */
const FOOTPRINT_M = 11.5;
/** На сколько след заходит за торец, когда луч перекрыт, м. */
const OVERHANG_M = 0.8;

/** Где рисовать машину на схеме: [начало, конец] вдоль платформы, м от въезда; null — пусто. */
export function footprintM(
  center: number | null,
  sensors: ScaleSensorsDTO,
): readonly [number, number] | null {
  if (center === null) return null;
  if (sensors.entryBeamBlocked) return [-OVERHANG_M, FOOTPRINT_M - OVERHANG_M];
  if (sensors.exitBeamBlocked)
    return [PLATFORM_LENGTH_M - FOOTPRINT_M + OVERHANG_M, PLATFORM_LENGTH_M + OVERHANG_M];
  const start = Math.min(Math.max(center - FOOTPRINT_M / 2, 0.3), PLATFORM_LENGTH_M - FOOTPRINT_M - 0.3);
  return [start, start + FOOTPRINT_M];
}
