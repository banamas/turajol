/**
 * Взведённые сбои демо-пульта: когда сервер не назвал машину («Колесо на краю весов» при пустых
 * весах, «Препятствие под стрелой»), пульт сам ждёт, пока сбой случится, и называет машину и место.
 *
 * Сработал — по датчикам, как видит экран весов или КПП:
 *  - весы: машина на платформе, а вес не пишется из-за перекрытого луча (captureBlock = beam_blocked);
 *  - КПП: ИК-луч под стрелой перекрыт, а на петле машины нет.
 * Луч ненадолго перекрывается и при обычном заезде на весы или проезде под стрелой, поэтому признак
 * должен продержаться FAULT_CONFIRM_MS.
 */
import type { GateStateDTO, ScaleStateDTO } from '@tz/shared';
import type { ArmedPlace } from './scenarioMeta';

/** Сколько реального времени признак сбоя должен держаться (переходные перекрытия луча — до ≈ 1–2 с). */
export const FAULT_CONFIRM_MS = 3_000;

/** Сколько реального времени ждём срабатывания (препятствие сервер снимает через 3 мин без машин). */
export const ARMED_WATCH_MS = 5 * 60_000;

/** Где и на какой машине сработал сбой. */
export interface FaultHit {
  place: ArmedPlace;
  /** Весы или пост КПП. */
  placeId: string;
  /** Машина; null — неизвестна (стрелу подняли без чтения номера). */
  plate: string | null;
}

/** Колесо на краю: на весах машина, а вес не записывается из-за перекрытого луча платформы. */
export function scaleFaultHit(state: ScaleStateDTO): FaultHit | null {
  if (state.captureBlock !== 'beam_blocked' || state.plate === null) return null;
  return { place: 'scale', placeId: state.id, plate: state.plate };
}

/** Препятствие под стрелой: луч перекрыт, петля свободна; машина — та, для которой подняли стрелу. */
export function gateFaultHit(state: GateStateDTO): FaultHit | null {
  const sensors = state.sensors;
  if (!sensors.controllerOnline || !sensors.irBeamBlocked || sensors.loopOccupied) return null;
  return { place: 'gate', placeId: state.gateId, plate: state.lastRead?.plate ?? null };
}

/** Тот же сбой — то же место и та же машина (иначе подтверждение начинается заново). */
export function sameHit(a: FaultHit | null | undefined, b: FaultHit | null | undefined): boolean {
  return a != null && b != null && a.place === b.place && a.placeId === b.placeId && a.plate === b.plate;
}

export interface ArmedWatch {
  /** Запись в журнале пульта, которой допишем номер. */
  id: number;
  place: ArmedPlace;
  /** Реальное время, после которого ждать перестаём. */
  until: number;
}

/** Кого из взведённых закрывает подтверждённый сбой: самый ранний живой с тем же местом. */
export function matchWatch(watches: readonly ArmedWatch[], hit: FaultHit, now: number): ArmedWatch | null {
  return watches.find((watch) => watch.place === hit.place && watch.until > now) ?? null;
}
