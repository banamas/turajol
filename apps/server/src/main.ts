/**
 * Точка сборки сервера «TuraJol»:
 *   конфигурация → БД (миграции, сид) → часы → шина → адаптеры оборудования → сервисы →
 *   фоновые задачи → [симулятор демо] → HTTP + SSE → адреса в локальной сети.
 * Корректная остановка по SIGINT/SIGTERM: задачи, потоки SSE, оборудование, БД.
 */
import { existsSync, mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { startOfLocalDay } from '@tz/shared';
import pino, { type Logger } from 'pino';
import { createAdapters } from './adapters';
import { readAdapterEnv } from './adapters/extra-config';
import { buildApp } from './app';
import { loadConfig, type Config } from './config';
import { PhysicsClock, Ticker, VirtualClock } from './core/clock';
import { EventBus } from './core/event-bus';
import { openDatabase, runMigrations, type DatabaseHandle } from './db/client';
import { recreateDatabase, isSeedStale } from './db/recreate';
import { clearOperationalData } from './db/repos';
import { seedDatabase } from './db/seed';
import { getSettings } from './db/settings';
import { loadSiteLayer } from './db/site-layer';
import { createServices } from './services';
import { lanUrls } from './services/bootstrap';
import { demoDayStart } from './services/demo';
import { registerJobs } from './services/jobs';
import { createSimulator } from './sim';

/** Настройки из apps/server/.env (если файл есть); переменные окружения процесса важнее файла. */
function loadDotEnv(): void {
  const file = join(process.cwd(), '.env');
  if (!existsSync(file)) return;
  const before = { ...process.env };
  process.loadEnvFile(file);
  Object.assign(process.env, before);
}

async function main(): Promise<void> {
  loadDotEnv();
  const config = loadConfig();
  const log = createLogger(config);
  const startedAt = Date.now();

  const handle = prepareDatabase(config, log, startedAt);
  const utcOffsetMin = getSettings(handle.db).utcOffsetMin;
  // ГИС-слой площадки проверяется до старта: с битым генпланом сервер не поднимается.
  const siteLayer = loadSiteLayer(config.siteFile, config.demo);
  if (config.demo && config.siteFile !== '') log.warn({ file: config.siteFile }, 'SITE_FILE is ignored in demo mode');
  log.info({ source: siteLayer.source, features: siteLayer.site.features.length }, 'site layer loaded');

  // Демо: «сегодня 07:40 по заводу», ускорение; прод — реальное время.
  const clock = new VirtualClock({
    startAt: config.demo ? demoDayStart(startedAt, config.demoStart, utcOffsetMin) : startedAt,
    speed: config.demo ? config.demoSpeed : 1,
  });
  const bus = new EventBus(log);
  // Физика весов в демо ускоряется вместе с часами (умеренно), в проде — реальное время.
  const physics = new PhysicsClock();
  if (config.demo) {
    physics.followDemoSpeed(config.demoSpeed);
    bus.subscribeClient((event) => {
      if (event.type === 'clock') physics.followDemoSpeed(event.data.paused ? 1 : event.data.speed);
    });
  }
  // Пояс завода для профиля пробок — из настроек, а не из переменной окружения.
  const adapters = createAdapters(config, clock, log, {
    ...readAdapterEnv(config),
    utcOffsetMin,
    ...(config.demo ? { physics } : {}),
  });
  const ticker = new Ticker(clock, log);

  const services = createServices({
    db: handle.db,
    clock,
    clockControls: config.demo ? clock : null,
    bus,
    log,
    adapters,
    site: siteLayer.site,
    physicsNow: () => physics.now(),
    config: {
      demo: config.demo,
      showcase: config.showcase,
      staffPin: config.staffPin,
      tokenSecret: config.tokenSecret,
      port: config.port,
      demoStart: config.demoStart,
      demoSpeed: config.demoSpeed,
    },
    onDemoReset: () => ticker.resetSchedule(),
    snapshotDir: join(config.dataDir, 'snapshots'),
  });
  registerJobs(ticker, services);

  // [SIM-HOOK] Демо-симулятор (apps/server/src/sim), только в демо: генерирует день и прогревает его
  // до текущего момента (07:40), затем двигает машины на каждом тике; сценарии пульта — через него.
  const simulator = adapters.sim
    ? createSimulator({ services, sim: adapters.sim, clock, ticker, bus, log })
    : null;
  if (simulator) {
    services.demo.setScenarioRunner(simulator);
    simulator.start();
  }

  const app = await buildApp({
    services,
    bus,
    config: {
      demo: config.demo,
      hardwareKey: config.hardwareKey,
      webDist: config.webDist,
      cors: process.env.NODE_ENV !== 'production',
    },
    logger: log,
  });

  services.start();
  ticker.start();
  await app.server.listen({ host: config.host, port: config.port });
  announce(config, log);

  let stopping = false;
  const shutdown = async (signal: string) => {
    if (stopping) return;
    stopping = true;
    log.info({ signal }, 'shutting down');
    ticker.stop();
    simulator?.stop();
    services.stop();
    await app.server.close();
    adapters.stop();
    handle.sqlite.close();
    log.info({}, 'stopped');
    process.exit(0);
  };
  process.on('SIGINT', () => void shutdown('SIGINT'));
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
}

/**
 * БД: миграции и сид демо-мира, если пусто. В демо история должна заканчиваться «вчера»:
 * засеянная в другой день база пересоздаётся, а сегодняшние рейсы прошлого запуска удаляются —
 * демо всегда начинается с чистого утра.
 */
function prepareDatabase(config: Config, log: Logger, now: number): DatabaseHandle {
  mkdirSync(config.dataDir, { recursive: true });
  let handle = openDatabase(config.dbFile);
  runMigrations(handle.db);
  if (config.demo && isSeedStale(handle.db, now)) {
    handle.sqlite.close();
    log.info({ file: config.dbFile }, 'demo database is missing or seeded on another day: recreating');
    handle = recreateDatabase(config.dbFile, { now }).handle;
  } else {
    const { seeded } = seedDatabase(handle.db, { now });
    if (seeded) log.info({ file: config.dbFile }, 'database seeded with the demo world');
  }
  if (config.demo) {
    const offset = getSettings(handle.db).utcOffsetMin;
    const { deletedVisits } = clearOperationalData(handle.db, { keepHistoryBefore: startOfLocalDay(now, offset) });
    if (deletedVisits > 0) log.info({ deletedVisits }, 'demo day cleared');
  }
  return handle;
}

/** pino; в разработке — читаемый вывод через pino-pretty (если пакет установлен). */
function createLogger(config: Config): Logger {
  const pretty = process.env.NODE_ENV !== 'production' && canResolve('pino-pretty');
  return pino({
    level: config.logLevel,
    ...(pretty
      ? { transport: { target: 'pino-pretty', options: { translateTime: 'HH:MM:ss', ignore: 'pid,hostname' } } }
      : {}),
  });
}

function canResolve(specifier: string): boolean {
  try {
    createRequire(import.meta.url).resolve(specifier);
    return true;
  } catch {
    return false;
  }
}

function announce(config: Config, log: Logger): void {
  const local = `http://localhost:${config.port}`;
  const lan = lanUrls(config.port);
  log.info({ local, lan, demo: config.demo, showcase: config.showcase }, `TuraJol запущен: ${local}${lan.length > 0 ? ` | в сети: ${lan.join(', ')}` : ''}`);
}

main().catch((err: unknown) => {
  console.error('Failed to start TuraJol server:', err);
  process.exit(1);
});
