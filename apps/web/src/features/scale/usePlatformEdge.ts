/**
 * «Колесо на краю платформы» простыми словами: стоит ли машина на весах не целиком и куда ей сдвинуться.
 *
 * Пока машина заезжает или съезжает, ИК-луч у торца перекрыт секунду-другую — это не нарушение,
 * и экран не должен мигать красным на каждой машине. Поэтому «на краю» — только если луч перекрыт
 * под нагрузкой дольше EDGE_GRACE_MS реального времени или сервер уже поднял тревогу platform_beam.
 */
import type { AlertDTO, ScaleSensorsDTO, ScaleStateDTO } from '@tz/shared';
import { useDelayedFlag } from '@/ui';
import { BEAM_STUCK_MS } from './manualCapture';
import { MIN_LOAD_KG } from './scalePhase';

/** Сколько реального времени луч может быть перекрыт под машиной, пока она просто заезжает. */
export const EDGE_GRACE_MS = 3_000;

/** Что сделать водителю: проехать вперёд (задние колёса на луче въезда) или сдать назад (передние за выездом). */
export type EdgeMove = 'forward' | 'back';

export interface PlatformEdge {
  /** Машина стоит не целиком — подтверждено (не просто заезжает). */
  held: boolean;
  /** Куда сдвинуться; null — непонятно (перекрыты оба луча или датчиков нет). */
  move: EdgeMove | null;
  /**
   * Луч перекрыт под машиной дольше BEAM_STUCK_MS реального времени — скорее неисправен датчик:
   * весовщику можно ввести вес числом (manualCapture.ts). Считается с открытия экрана.
   */
  stuck: boolean;
}

/** Направление по лучам: перекрыт въезд — вперёд, выезд — назад, оба — машина длиннее платформы. */
export function edgeMove(sensors: ScaleSensorsDTO | null | undefined): EdgeMove | null {
  if (!sensors || sensors.entryBeamBlocked === sensors.exitBeamBlocked) return null;
  return sensors.entryBeamBlocked ? 'forward' : 'back';
}

/** Луч перекрыт под нагрузкой — то, что сервер называет captureBlock = 'beam_blocked'. */
export function beamBlockedUnderLoad(state: ScaleStateDTO): boolean {
  return state.online && state.captureBlock === 'beam_blocked' && state.kg >= MIN_LOAD_KG;
}

export function usePlatformEdge(state: ScaleStateDTO, beamAlert: AlertDTO | null): PlatformEdge {
  const blocked = beamBlockedUnderLoad(state);
  const sustained = useDelayedFlag(blocked, EDGE_GRACE_MS);
  const stuck = useDelayedFlag(blocked, BEAM_STUCK_MS);
  const held = blocked && (sustained || beamAlert !== null);
  return { held, move: held ? edgeMove(state.sensors) : null, stuck: held && stuck };
}
