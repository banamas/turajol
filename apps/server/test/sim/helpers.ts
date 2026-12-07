/**
 * Стенд тестов симулятора: засеянная in-memory БД (образ сида копируется — быстро), план дня
 * конкурса и HeadlessDay — те же сервисы и движок, что в живом демо, на мгновенном железе и FixedClock.
 * Логгер копит записи: тест проверяет, что ничего не упало «молча».
 */
import Database from 'better-sqlite3';
import { drizzle } from 'drizzle-orm/better-sqlite3';
import { HOUR, MINUTE } from '@tz/shared';
import { SimTrafficProvider } from '../../src/adapters';
import { FixedClock } from '../../src/core/clock';
import type { RootDb } from '../../src/db/client';
import * as schema from '../../src/db/schema';
import { getSettings } from '../../src/db/settings';
import { DEFAULT_PARAMS } from '../../src/domain/params';
import type { Logger } from '../../src/services';
import {
  HeadlessDay,
  SimWorld,
  firstEventAt,
  planForDay,
  type DayPlan,
  type EngineState,
  type HeadlessSchedule,
} from '../../src/sim';
import { NOW, UTC_OFFSET_MIN, seededDb } from '../db/helpers';

let seedImage: Buffer | null = null;

function freshDatabase(): { sqlite: Database.Database; db: RootDb } {
  if (seedImage === null) {
    const seeded = seededDb(NOW);
    seedImage = seeded.sqlite.serialize();
    seeded.sqlite.close();
  }
  const sqlite = new Database(seedImage);
  sqlite.pragma('foreign_keys = ON');
  return { sqlite, db: drizzle(sqlite, { schema }) };
}

export interface LogRecord {
  level: 'debug' | 'info' | 'warn' | 'error';
  obj: unknown;
  msg: string | undefined;
}

export class RecordingLogger implements Logger {
  readonly records: LogRecord[] = [];
  debug = (obj: unknown, msg?: string) => void this.records.push({ level: 'debug', obj, msg });
  info = (obj: unknown, msg?: string) => void this.records.push({ level: 'info', obj, msg });
  warn = (obj: unknown, msg?: string) => void this.records.push({ level: 'warn', obj, msg });
  error = (obj: unknown, msg?: string) => void this.records.push({ level: 'error', obj, msg });

  errors(): LogRecord[] {
    return this.records.filter((r) => r.level === 'error');
  }
}

export interface SimStand {
  readonly db: RootDb;
  readonly plan: DayPlan;
  readonly log: RecordingLogger;
  /** Текущий прогон дня (после handOver — новый экземпляр сервисов на той же БД). */
  day: HeadlessDay;
  /** Момент дня конкурса по заводу: at('09:30'). */
  at(hm: string): number;
  /** Передать состояние дня новому экземпляру сервисов — как прогрев передаёт его живому серверу. */
  handOver(): EngineState;
  close(): void;
}

/** Пингов за шаг в тестах: как в прогреве — сутки прогоняются за секунды. */
export const TEST_PING_BUDGET = 3;

/** 29.11.2026 00:00 по заводу. */
export const DAY_START = NOW - 7 * HOUR - 40 * MINUTE;

export function createSimStand(): SimStand {
  const { sqlite, db } = freshDatabase();
  const log = new RecordingLogger();
  const world = SimWorld.shared();
  const plan = planForDay(world, getSettings(db), DEFAULT_PARAMS.slots, NOW);
  const traffic = new SimTrafficProvider({
    clock: new FixedClock(DAY_START),
    connectivity: { isOnline: () => true, setOnline: () => undefined, onChange: () => () => undefined },
    utcOffsetMin: UTC_OFFSET_MIN,
  });
  const dayFrom = (startAt: number, initial: EngineState | null) =>
    new HeadlessDay({
      db,
      log,
      world,
      plan,
      startAt,
      trafficFactor: (routeId, at) => traffic.factorAt(routeId, at),
      runStock: true,
      pingBudget: TEST_PING_BUDGET,
      initial,
    });
  const stand: SimStand = {
    db,
    plan,
    log,
    day: dayFrom(firstEventAt(plan), null),
    at(hm) {
      const [h, m] = hm.split(':').map(Number);
      return DAY_START + (h ?? 0) * HOUR + (m ?? 0) * MINUTE;
    },
    handOver() {
      const now = stand.day.clock.now();
      const state = stand.day.release();
      stand.day = dayFrom(now, state);
      return state;
    },
    close() {
      sqlite.close();
    },
  };
  return stand;
}

/**
 * Прогнать день кусками по полчаса, отдавая управление циклу событий между ними: прогон длится
 * десятки секунд, и раннер тестов не должен считать воркер зависшим.
 */
export async function runDay(
  stand: SimStand,
  until: number,
  schedule: HeadlessSchedule,
  /** Проверка после каждого получаса прогона (момент — конец куска). */
  onChunk?: (now: number) => void,
): Promise<void> {
  const chunk = 30 * MINUTE;
  for (let t = stand.day.clock.now(); t < until; t = Math.min(until, t + chunk)) {
    stand.day.runUntil(Math.min(until, t + chunk), schedule);
    onChunk?.(stand.day.clock.now());
    await new Promise((resolve) => setImmediate(resolve));
  }
}
