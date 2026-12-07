/**
 * Проехала ли машина последнего чтения — по датчикам полосы, а не по стреле. Стрелу может держать
 * поднятой препятствие под ней, и тогда «Камера ГРЗ · въезд» висела бы на проехавшей машине с идущими
 * часами и REC, будто она ещё под стрелой.
 *
 * Правило: после чтения машина была в полосе, когда стрела открывалась или открыта (петля занята или
 * луч перекрыт ею, а не препятствием), а теперь полоса пуста (laneClearOfTruck) — значит, проехала.
 * Стрела важна: перед опущенной стрелой петля может освободиться и без проезда (машина ждёт решения
 * охраны чуть дальше от петли), а машина на петле под опускающейся стрелой — это уже следующая, она
 * ждёт своего чтения. Раз проехавшая так и остаётся
 * проехавшей: следующая машина на петле — это уже следующее чтение. Если машину в полосе мы так и не
 * увидели (въезд вручную, QR, веб-камера без грузовика), ничего не решаем — остаётся прежнее правило
 * «свежести» ответа поста (gateAnswer).
 *
 * Исключение — чтение, которое уже было последним, когда экран открыли (перезагрузка сразу после
 * проезда): проезда мы не видели и не увидим. Если в этот момент машины в полосе нет — она уже за
 * стрелой (или её отогнали), и кадр события — стоп-кадр, а не «живой» REC. Чтения, ждущие охрану,
 * сюда не относятся: их машина ждёт решения у будки.
 */
import type { BarrierState, GateSensorsDTO, PlateReadDTO } from '@tz/shared';
import { useState } from 'react';
import { needsOperator } from '../readMeta';
import { laneClearOfTruck } from './gateSensors';

export interface PassState {
  readonly readId: string | null;
  /** После чтения машина была в полосе, когда стрела открывалась или открыта. */
  readonly sawTruck: boolean;
  /** Машина проехала: была в полосе, теперь полоса пуста. */
  readonly passed: boolean;
}

export const NO_PASS: PassState = { readId: null, sawTruck: false, passed: false };

/**
 * Следующее состояние; тот же объект, если ничего не изменилось (безопасно для setState при рендере).
 * restored — чтение уже было последним при открытии экрана (его приезд мы не видели): тогда пустая
 * полоса при первом же взгляде на него значит «машина уже проехала».
 */
export function trackPass(
  prev: PassState,
  readId: string | null,
  sensors: GateSensorsDTO | null | undefined,
  barrier: BarrierState,
  obstacle: boolean,
  restored = false,
): PassState {
  const isNew = prev.readId !== readId;
  const base = isNew ? { readId, sawTruck: false, passed: false } : prev;
  if (readId === null || base.passed || !sensors || !sensors.controllerOnline) return base;
  // Только при первом взгляде: если машина стояла на петле и потом уехала без проезда — это не проезд.
  if (isNew && restored && laneClearOfTruck(sensors, obstacle)) return { ...base, passed: true };
  const truckInLane = sensors.loopOccupied || (sensors.irBeamBlocked && !obstacle);
  const boomUp = barrier === 'opening' || barrier === 'open';
  if (truckInLane) return base.sawTruck || !boomUp ? base : { ...base, sawTruck: true };
  if (base.sawTruck && laneClearOfTruck(sensors, obstacle)) return { ...base, passed: true };
  return base;
}

/**
 * Проехала ли машина последнего чтения (см. trackPass). read: undefined — данные поста ещё не загружены;
 * первое загруженное чтение — «восстановленное» (экран открыли после него).
 */
export function useReadPassed(
  read: PlateReadDTO | null | undefined,
  sensors: GateSensorsDTO | null | undefined,
  barrier: BarrierState,
  obstacle: boolean,
): boolean {
  const [state, setState] = useState<PassState>(NO_PASS);
  // undefined — ещё не знаем; null — при открытии чтений не было.
  const [firstReadId, setFirstReadId] = useState<string | null | undefined>(undefined);
  const readId = read?.id ?? null;
  const loadedFirst = firstReadId === undefined && read !== undefined ? readId : firstReadId;
  if (loadedFirst !== firstReadId) setFirstReadId(loadedFirst);
  const restored = read != null && read.id === loadedFirst && !needsOperator(read);
  const next = trackPass(state, readId, sensors, barrier, obstacle, restored);
  if (next !== state) setState(next);
  return next.passed;
}
