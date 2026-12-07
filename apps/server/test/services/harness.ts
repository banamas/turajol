/**
 * Стенд интеграционных тестов: засеянная in-memory SQLite (копия одного сида — быстро),
 * FixedClock на утро дня конкурса, все сервисы как в main.ts, но с поддельным железом
 * и без фоновых таймеров. Логгер копит ошибки: тест проверяет, что ничего не упало «молча».
 */
import Database from 'better-sqlite3';
import { drizzle } from 'drizzle-orm/better-sqlite3';
import type { AiMode } from '@tz/shared';
import { HOUR, MINUTE } from '@tz/shared';
import { MockOneCClient, SimPlateCamera, SimSmsGateway, type TrafficProvider } from '../../src/adapters';
import { NoTrafficProvider } from '../../src/adapters/traffic/no-traffic';
import { FixedClock, type ClockState } from '../../src/core/clock';
import { EventBus } from '../../src/core/event-bus';
import type { RootDb } from '../../src/db/client';
import * as schema from '../../src/db/schema';
import { saveSettings } from '../../src/db/settings';
import { createServices, type Logger, type Services } from '../../src/services';
import type { ClockControls } from '../../src/services/clock';
import { NOW, seededDb } from '../db/helpers';
import { FakeBarrier, FakeConnectivity, FakeScale, ManualRealTime } from './fakes';

let seedImage: Buffer | null = null;

/** Сид делается один раз на файл тестов, дальше — копия образа БД (миллисекунды вместо секунды). */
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

class RecordingLogger implements Logger {
  readonly records: LogRecord[] = [];
  debug = (obj: unknown, msg?: string) => void this.records.push({ level: 'debug', obj, msg });
  info = (obj: unknown, msg?: string) => void this.records.push({ level: 'info', obj, msg });
  warn = (obj: unknown, msg?: string) => void this.records.push({ level: 'warn', obj, msg });
  error = (obj: unknown, msg?: string) => void this.records.push({ level: 'error', obj, msg });
}

/** Управление FixedClock так же, как демо-пульт управляет VirtualClock. */
class FixedClockControls implements ClockControls {
  private speed = 1;
  private paused = false;
  constructor(private readonly clock: FixedClock) {}
  setSpeed(speed: number): void {
    this.speed = speed;
  }
  pause(): void {
    this.paused = true;
  }
  resume(): void {
    this.paused = false;
  }
  jumpTo(ms: number): void {
    this.clock.set(ms);
  }
  state(): ClockState {
    return { now: this.clock.now(), speed: this.speed, paused: this.paused };
  }
}

export interface HarnessOptions {
  aiMode?: AiMode;
  now?: number;
  /** Папка снимков ANPR-камер; нет — снимки камер не сохраняются. */
  snapshotDir?: string;
  /** Источник пробок; по умолчанию — нет данных (прогноз по профилю маршрута). */
  traffic?: TrafficProvider;
}

export interface Harness {
  readonly db: RootDb;
  readonly clock: FixedClock;
  readonly real: ManualRealTime;
  readonly bus: EventBus;
  readonly services: Services;
  readonly camera: SimPlateCamera;
  readonly barrier: FakeBarrier;
  readonly scales: { readonly wb1: FakeScale; readonly wb2: FakeScale };
  readonly sms: SimSmsGateway;
  readonly onec: MockOneCClient;
  readonly connectivity: FakeConnectivity;
  readonly log: RecordingLogger;
  /** Момент сегодняшнего дня по заводу: at('09:30'). */
  at(hm: string): number;
  advance(ms: number): void;
  /** Ошибки, записанные в лог (проглоченные исключения фоновых эффектов). */
  errors(): LogRecord[];
  close(): void;
}

/** 29.11.2026 00:00 по заводу (UTC+5): NOW — 07:40. */
const DAY_START = NOW - 7 * HOUR - 40 * MINUTE;

export function createHarness(options: HarnessOptions = {}): Harness {
  const { sqlite, db } = freshDatabase();
  if (options.aiMode) saveSettings(db, { aiMode: options.aiMode });
  const clock = new FixedClock(options.now ?? NOW);
  const real = new ManualRealTime();
  const log = new RecordingLogger();
  const bus = new EventBus(log);
  const connectivity = new FakeConnectivity();
  const camera = new SimPlateCamera({ id: 'cam_gate1', gateId: 'gate1', clock, log });
  const barrier = new FakeBarrier('gate1', clock);
  const scales = { wb1: new FakeScale('wb1', clock, real), wb2: new FakeScale('wb2', clock, real) };
  const sms = new SimSmsGateway(connectivity, clock);
  const onec = new MockOneCClient();
  const services = createServices({
    db,
    clock,
    clockControls: new FixedClockControls(clock),
    bus,
    log,
    adapters: {
      connectivity,
      cameras: new Map([[camera.id, camera]]),
      barriers: new Map([[barrier.id, barrier]]),
      scales: new Map<string, FakeScale>([
        ['wb1', scales.wb1],
        ['wb2', scales.wb2],
      ]),
      sms,
      traffic: options.traffic ?? new NoTrafficProvider(),
      onec,
    },
    config: { demo: true, tokenSecret: 'test-secret-0123456789abcdef0123456789', port: 8080, demoStart: '07:40', demoSpeed: 10 },
    realNow: real.now,
    reactivePlanner: false,
    snapshotDir: options.snapshotDir ?? null,
  });
  services.weighing.start();
  services.gate.start();

  return {
    db,
    clock,
    real,
    bus,
    services,
    camera,
    barrier,
    scales,
    sms,
    onec,
    connectivity,
    log,
    at(hm) {
      const [h, m] = hm.split(':').map(Number);
      return DAY_START + (h ?? 0) * HOUR + (m ?? 0) * MINUTE;
    },
    advance(ms) {
      clock.advance(ms);
    },
    errors() {
      return log.records.filter((r) => r.level === 'error');
    },
    close() {
      services.stop();
      camera.stop();
      sqlite.close();
    },
  };
}

/** Отправленные SMS на номер (журнал симулятора шлюза). */
export function smsTo(h: Harness, phone: string): string[] {
  return h.sms
    .sent()
    .filter((r) => r.phone === phone)
    .map((r) => r.text);
}

/** Дождаться отложенных обещаний (отправка SMS, команда шлагбауму). */
export async function flushPromises(): Promise<void> {
  await new Promise((resolve) => setImmediate(resolve));
}
