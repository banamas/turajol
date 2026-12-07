/**
 * Движение машины по линии за заданное время. Скорость может меняться по участкам
 * (трасса быстрее территории завода) — для этого профиль «доля времени → пройденные метры».
 */
import type { LonLat } from '../geo/geodesy';
import { makePolyline, pointAt, type Polyline } from '../geo/polyline';

export interface ProfilePoint {
  /** Доля времени движения 0…1. */
  readonly t: number;
  /** Пройдено к этому моменту, м. */
  readonly d: number;
}

export type Easing = 'linear' | 'smooth';

export interface Motion {
  readonly line: Polyline;
  /** Вершина графа для каждой точки линии (null — не вершина). На трассе — все null. */
  readonly nodes: readonly (string | null)[];
  readonly startMs: number;
  readonly durationMs: number;
  readonly profile: readonly ProfilePoint[];
  readonly easing: Easing;
  /** Курс после прибытия (курс места стоянки); null — курс последнего отрезка. */
  readonly endHeading: number | null;
}

export interface MotionSample {
  readonly at: LonLat;
  readonly heading: number;
  /** Пройдено от начала линии, м. */
  readonly distance: number;
  readonly done: boolean;
}

/** Плавный разгон и торможение (smoothstep). */
function ease(t: number, easing: Easing): number {
  return easing === 'smooth' ? t * t * (3 - 2 * t) : t;
}

function distanceAt(profile: readonly ProfilePoint[], t: number): number {
  for (let i = 1; i < profile.length; i++) {
    const a = profile[i - 1]!;
    const b = profile[i]!;
    if (t <= b.t) return b.t === a.t ? b.d : a.d + ((t - a.t) / (b.t - a.t)) * (b.d - a.d);
  }
  return profile[profile.length - 1]?.d ?? 0;
}

export interface MotionOptions {
  readonly points: readonly LonLat[];
  readonly nodes?: readonly (string | null)[];
  readonly startMs: number;
  readonly durationMs: number;
  readonly easing?: Easing;
  readonly endHeading?: number | null;
  /** Участки с разной скоростью: длина участка, м, и время на него (в любых единицах — нормируется). */
  readonly legs?: readonly { readonly lengthM: number; readonly time: number }[];
}

export function createMotion(options: MotionOptions): Motion {
  const line = makePolyline(options.points, true);
  const legs = options.legs?.filter((leg) => leg.lengthM > 0 && leg.time > 0) ?? [];
  const profile: ProfilePoint[] = [{ t: 0, d: 0 }];
  const totalTime = legs.reduce((sum, leg) => sum + leg.time, 0);
  if (legs.length > 1 && totalTime > 0) {
    let t = 0;
    let d = 0;
    for (const leg of legs) {
      t += leg.time / totalTime;
      d = Math.min(line.length, d + leg.lengthM);
      profile.push({ t, d });
    }
    profile[profile.length - 1] = { t: 1, d: line.length };
  } else {
    profile.push({ t: 1, d: line.length });
  }
  return {
    line,
    nodes: options.nodes ?? line.points.map(() => null),
    startMs: options.startMs,
    durationMs: Math.max(1, options.durationMs),
    profile,
    easing: options.easing ?? 'smooth',
    endHeading: options.endHeading ?? null,
  };
}

export function sampleMotion(motion: Motion, nowMs: number): MotionSample {
  const raw = (nowMs - motion.startMs) / motion.durationMs;
  const t = Math.min(1, Math.max(0, raw));
  const distance = distanceAt(motion.profile, ease(t, motion.easing));
  const p = pointAt(motion.line, distance);
  const done = raw >= 1;
  return { at: p.at, heading: done && motion.endHeading !== null ? motion.endHeading : p.heading, distance, done };
}

/**
 * Куда продолжать, если цель сменилась на ходу: ближайшая вершина графа впереди
 * и точки линии до неё (машина не разворачивается посреди проезда).
 */
export function nextNodeAhead(motion: Motion, distance: number): { node: string; lead: LonLat[] } | null {
  const lead: LonLat[] = [];
  for (let i = 0; i < motion.line.points.length; i++) {
    if (motion.line.cum[i]! <= distance + 0.01) continue;
    const node = motion.nodes[i] ?? null;
    if (node !== null) return { node, lead };
    lead.push(motion.line.points[i]!);
  }
  return null;
}
