/**
 * Главное состояние весовой одним словом (docs/DATA_PRINCIPLES.md §1, «Весовая»):
 * «Весы свободны / Заезжайте / Взвешивание… / Колесо на краю / Готово: вес совпал / Расхождение: задержать».
 *
 * Как сервер описывает платформу (apps/server/src/services/weighing.ts):
 *  - visitId — машина, которую весы ждут или взвешивают (голова очереди или назначенная вручную);
 *  - после фиксации веса visitId остаётся, пока машина не съедет, — в это время показываем итог;
 *  - вес на платформе ниже порога нагрузки — машины на ней физически нет;
 *  - captureBlock — почему вес сейчас не записывается: нет связи, машина стоит не целиком, вес колеблется.
 */
import type { ScaleStateDTO, VisitDTO } from '@tz/shared';
import {
  Activity,
  ArrowDownToLine,
  ArrowLeftRight,
  CircleCheck,
  FileQuestion,
  OctagonAlert,
  Scale,
  TriangleAlert,
  Unplug,
  type LucideIcon,
} from 'lucide-react';
import type { Tone } from '@/ui';
import { nextWeighStep, type WeighStep } from './weighing';

/** Меньше этого на платформе — машины нет (как minLoadKg на сервере, domain/params.ts). */
export const MIN_LOAD_KG = 1_000;

export type ScalePhase =
  | 'offline'
  | 'free'
  | 'unassigned'
  | 'driveOn'
  | 'weighing'
  | 'edge'
  | 'stalled'
  | 'doneFirst'
  | 'doneOk'
  | 'doneWarning'
  | 'doneHold'
  | 'doneNoWaybill';

export const PHASE_META: Readonly<Record<ScalePhase, { tone: Tone; icon: LucideIcon }>> = {
  offline: { tone: 'danger', icon: Unplug },
  free: { tone: 'neutral', icon: Scale },
  unassigned: { tone: 'warning', icon: TriangleAlert },
  driveOn: { tone: 'info', icon: ArrowDownToLine },
  weighing: { tone: 'info', icon: Activity },
  // Красный — нужно действие: водитель должен сдвинуться, иначе вес не записать (DATA_PRINCIPLES §4).
  edge: { tone: 'danger', icon: ArrowLeftRight },
  stalled: { tone: 'warning', icon: TriangleAlert },
  doneFirst: { tone: 'success', icon: CircleCheck },
  doneOk: { tone: 'success', icon: CircleCheck },
  doneWarning: { tone: 'warning', icon: TriangleAlert },
  doneHold: { tone: 'danger', icon: OctagonAlert },
  doneNoWaybill: { tone: 'neutral', icon: FileQuestion },
};

/** Какое взвешивание идёт на платформе. */
export function platformStep(state: ScaleStateDTO, visit: VisitDTO | undefined): WeighStep {
  if (state.step === 'first' || state.step === 'second') return state.step;
  return visit ? nextWeighStep(visit) : 'first';
}

/** Вес этого шага уже записан — машина стоит на платформе с готовым итогом и сейчас съедет. */
export function stepRecorded(visit: VisitDTO | undefined, step: WeighStep): boolean {
  if (!visit) return false;
  return step === 'first' ? visit.weights.firstKg !== null : visit.weights.secondKg !== null;
}

export interface ScalePhaseInput {
  state: ScaleStateDTO;
  visit: VisitDTO | undefined;
  /** Вес не успокаивается дольше минуты (реального времени). */
  stalled: boolean;
  /** Машина стоит не целиком — луч перекрыт дольше, чем длится заезд (usePlatformEdge). */
  edge?: boolean;
}

export function scalePhase({ state, visit, stalled, edge = false }: ScalePhaseInput): ScalePhase {
  if (!state.online || state.captureBlock === 'offline') return 'offline';
  const loaded = state.kg >= MIN_LOAD_KG;
  if (!state.visitId) return loaded ? 'unassigned' : 'free';
  const step = platformStep(state, visit);
  if (stepRecorded(visit, step) && visit) {
    if (step === 'first') return 'doneFirst';
    switch (visit.weights.verdict) {
      case 'ok':
        return 'doneOk';
      case 'warning':
        return 'doneWarning';
      case 'critical':
        return 'doneHold';
      default:
        return 'doneNoWaybill';
    }
  }
  if (!loaded) return 'driveOn';
  if (edge && state.captureBlock === 'beam_blocked') return 'edge';
  if (!state.stable && stalled) return 'stalled';
  return 'weighing';
}

/**
 * Нет связи: стоит ли на платформе машина, вес которой ещё нужно записать, — только её карточку и
 * «Записать вручную…» показываем весовщику. Если её вес этого шага уже записан (она съезжала, когда
 * пропала связь) или последнее показание — пустая платформа без перекрытых лучей, машины на весах нет:
 * сервер держит её номер лишь потому, что без связи не видит, как она съехала.
 */
export function offlineTruckOnPlatform(state: ScaleStateDTO, visit: VisitDTO | undefined): boolean {
  if (!state.visitId) return false;
  if (stepRecorded(visit, platformStep(state, visit))) return false;
  const beams = state.sensors?.entryBeamBlocked === true || state.sensors?.exitBeamBlocked === true;
  return state.kg >= MIN_LOAD_KG || beams;
}

/**
 * Без связи: показывать ли машину весовщику. Тревога scale_offline уже говорит, кто стоял на весах в
 * момент обрыва (visitId; null — никто или уже взвешенный съезжал); пока её нет — судим по показанию.
 * alertVisitId: undefined — тревоги ещё нет.
 */
export function offlineTruckShown(
  state: ScaleStateDTO,
  visit: VisitDTO | undefined,
  alertVisitId: string | null | undefined,
): boolean {
  if (!state.visitId) return false;
  if (alertVisitId !== undefined) return alertVisitId === state.visitId && !stepRecorded(visit, platformStep(state, visit));
  return offlineTruckOnPlatform(state, visit);
}

/** Можно ли весовщику поставить другую машину на весы: только пока платформа пуста. */
export function canAssign(state: ScaleStateDTO): boolean {
  return state.online && state.kg < MIN_LOAD_KG;
}
