/**
 * Физика симулятора весов (чистые функции от времени).
 *
 * Когда машина заезжает на платформу, вес нарастает по мере заезда осей (≈1,5 с), затем
 * платформа «качается»: небольшой перелёт (≈1 % от груза, не больше 400 кг) и затухающие
 * колебания. Шум тензодатчиков сначала ±60 кг (машина ещё раскачивается), потом ±10 кг.
 * Так ведёт себя настоящая весовая — и так жюри видит, что вес фиксируется не мгновенно,
 * а после стабилизации.
 */
import { uniform, type Rng } from '../util/random';

export interface LoadStep {
  fromKg: number;
  toKg: number;
  /** Реальное время начала изменения нагрузки, мс. */
  startedAt: number;
}

export const LOAD_DYNAMICS = {
  rampMs: 1_500,
  /** Доля изменения нагрузки, задающая амплитуду колебаний после заезда. */
  overshootRatio: 0.02,
  maxOvershootKg: 400,
  oscillationHz: 0.7,
  oscillationDecayMs: 600,
  noiseStartKg: 60,
  noiseEndKg: 10,
  noiseDecayMs: 1_000,
} as const;

/** Детерминированная (без шума) нагрузка на платформу в момент atMs. */
export function loadSignalKg(step: LoadStep, atMs: number): number {
  const t = Math.max(0, atMs - step.startedAt);
  const delta = step.toKg - step.fromKg;
  if (t < LOAD_DYNAMICS.rampMs) {
    const p = t / LOAD_DYNAMICS.rampMs;
    return step.fromKg + delta * p * p * (3 - 2 * p); // плавный заезд без рывка в начале и конце
  }
  const sinceRamp = t - LOAD_DYNAMICS.rampMs;
  const amplitude = Math.sign(delta) * Math.min(Math.abs(delta) * LOAD_DYNAMICS.overshootRatio, LOAD_DYNAMICS.maxOvershootKg);
  return (
    step.toKg +
    amplitude *
      Math.exp(-sinceRamp / LOAD_DYNAMICS.oscillationDecayMs) *
      Math.sin((2 * Math.PI * LOAD_DYNAMICS.oscillationHz * sinceRamp) / 1_000)
  );
}

/** Шум датчиков: равномерный в ±амплитуде, амплитуда затухает после изменения нагрузки. */
export function sensorNoiseKg(step: LoadStep, atMs: number, rng: Rng): number {
  const t = Math.max(0, atMs - step.startedAt);
  const amplitude =
    LOAD_DYNAMICS.noiseEndKg +
    (LOAD_DYNAMICS.noiseStartKg - LOAD_DYNAMICS.noiseEndKg) * Math.exp(-t / LOAD_DYNAMICS.noiseDecayMs);
  return uniform(rng, -amplitude, amplitude);
}
